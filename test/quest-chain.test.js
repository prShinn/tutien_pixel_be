'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mysql = require('mysql2/promise');
const { createCatalogService } = require('../src/catalog/catalog-service');
const { validateQuestDefinition, assertQuestGraph } = require('../src/quests/quest-service');
const { checkRequirements } = require('../src/quests/quest-requirements');
const { makeSnapshot } = require('../src/quests/quest-catalog');
const { createMysqlStore } = require('../src/store/mysql-store');

const catalog = createCatalogService();
const items = catalog.listItems();
const base = (over = {}) => ({
  id: 'chain-02', category: 'main', title: 'Bước hai', giver: 'Lão Tu Sĩ', location: 'Trấn', summary: 'Mô tả', objective: 'Diệt yêu',
  target: 3, initialProgress: 0, initialStatus: 'active', eventType: 'monster_kill', rewards: [], ...over,
});

test('linh thạch gồm ba phẩm vật phẩm, mỗi phẩm gấp 10 phẩm dưới', () => {
  const [low, mid, top] = ['STONE_LINH_NHO', 'STONE_LINH_TRUNG', 'STONE_LINH_CUC'].map((code) => catalog.getItemByCode(code));
  assert.equal(mid.giaTriTuVi, low.giaTriTuVi * 10);
  assert.equal(top.giaTriTuVi, mid.giaTriTuVi * 10);
  assert.deepEqual([low.giaMua, mid.giaMua, top.giaMua], [0, 0, 0]);
});

test('quest definition normalizes chain, requirements and hidden flag', () => {
  const quest = validateQuestDefinition(base({
    chainId: 'nhap-mon', chainName: ' Nhập môn ', chainStep: 2,
    requirements: { minRealm: 4, minCombatPower: 500, xu: 100, items: [{ itemId: 'STONE_LINH_TRUNG', amount: 2 }] },
    hidden: false,
  }), items);
  assert.equal(quest.chainName, 'Nhập môn');
  assert.equal(quest.initialStatus, 'available');
  assert.equal(quest.requirements.items[0].name, 'Trung Phẩm Linh Thạch');
  assert.equal('hidden' in quest, false);
  const cleared = validateQuestDefinition({ ...quest, chainId: null, requirements: null }, items);
  assert.equal('chainStep' in cleared, false);
  assert.equal('requirements' in cleared, false);
  assert.throws(() => validateQuestDefinition(base({ requirements: { minRealm: 14 } }), items), { code: 'INVALID_QUEST_REQUIREMENT' });
  assert.throws(() => validateQuestDefinition(base({ requirements: { items: [{ itemId: 'WEAPON_TRUC_KIEM', amount: 1 }] } }), items), { code: 'INVALID_QUEST_REQUIREMENT' });
  assert.throws(() => validateQuestDefinition(base({ requirements: { linhThach: 5 } }), items), { code: 'INVALID_QUEST_REQUIREMENT' });
  assert.throws(() => validateQuestDefinition(base({ chainId: 'a', chainStep: 1 }), items), { code: 'INVALID_QUEST_CHAIN' });
});

test('quest graph rejects missing parents, cycles, duplicate steps and hiding a parent', () => {
  const first = base({ id: 'a', chainId: 'c', chainName: 'C', chainStep: 1 });
  const second = base({ id: 'b', requiresQuestId: 'a', chainId: 'c', chainName: 'C', chainStep: 2 });
  assert.doesNotThrow(() => assertQuestGraph(second, [first]));
  assert.throws(() => assertQuestGraph(base({ id: 'x', requiresQuestId: 'khong-co' }), [first]), { code: 'INVALID_QUEST_PREREQUISITE' });
  assert.throws(() => assertQuestGraph({ ...first, requiresQuestId: 'b' }, [first, second]), { code: 'INVALID_QUEST_PREREQUISITE' });
  assert.throws(() => assertQuestGraph(base({ id: 'd', chainId: 'c', chainName: 'C', chainStep: 2 }), [first, second]), { code: 'INVALID_QUEST_CHAIN' });
  assert.throws(() => assertQuestGraph({ ...first, hidden: true }, [first, second]), { code: 'QUEST_IN_USE' });
});

test('snapshot drops hidden quests and lists unmet requirements', () => {
  const quests = [
    base({ id: 'open', initialStatus: 'available', requirements: { minRealm: 4, xu: 100 } }),
    base({ id: 'gone', hidden: true }),
  ];
  const snapshot = makeSnapshot({ revision: 1, trackedId: 'gone' }, [], quests, 1, { xu: 150, realmName: () => 'Chân Nguyên' });
  assert.deepEqual(snapshot.quests.map((quest) => quest.id), ['open']);
  assert.equal(snapshot.trackedId, null);
  assert.deepEqual(snapshot.quests[0].requirements.map((entry) => entry.met), [false, true]);
  assert.equal(checkRequirements(undefined).length, 0);
});

test('hidden quest stays visible and claimable for players who already accepted it', () => {
  const hidden = [base({ id: 'gone', hidden: true })];
  for (const status of ['active', 'ready', 'completed']) {
    const snapshot = makeSnapshot({ revision: 1, trackedId: null }, [{ questId: 'gone', status, progress: 1 }], hidden);
    assert.deepEqual(snapshot.quests.map((quest) => quest.status), [status]);
  }
});

// Kết nối MySQL giả: chỉ đủ để kiểm thứ tự kiểm điều kiện và thu phí trong transaction.
async function withStore(state, run) {
  const log = { writes: [], commits: 0, rollbacks: 0 };
  const player = {
    id: 'p1', userId: 'u1', name: 'A', gender: 'MALE', linhCan: 'KIM', profession: 'MELEE', realmCode: 'PHAM_NHAN', realmStage: 1,
    tuVi: 0, tuViLinhCan: 0, hp: 100, maxHp: 100, mp: 50, maxMp: 50, str: 5, agi: 5, vit: 5, ene: 5, unspentPoints: 0, inventoryCapacity: 40, mapCode: 'thanh_lam', version: 1,
  };
  const answer = (sql, params) => {
    if (sql.includes('FROM players')) return [[player]];
    if (sql.includes('FROM idempotency_keys')) return [[]];
    if (sql.includes('SELECT status, progress FROM player_quests')) return [[{ status: 'available', progress: 0 }]];
    if (sql.includes('FROM player_quest_meta')) return [[{ revision: 1, trackedId: null }]];
    if (sql.includes('FROM player_quests')) return [[{ questId: 'paid', status: 'available', progress: 0 }]];
    if (sql.includes('FROM wallets')) return [[{ xu: state.xu, linhThach: 0 }]];
    if (sql.includes('FROM inventory_items WHERE player_id = ? AND item_code')) return [[{ id: 'inv1', itemCode: params[1], quantity: state.stones }]];
    if (/^\s*(UPDATE|DELETE|INSERT)/.test(sql)) { log.writes.push({ sql, params }); return [{ affectedRows: 1 }]; }
    return [[]];
  };
  const connection = {
    async beginTransaction() {}, async commit() { log.commits += 1; }, async rollback() { log.rollbacks += 1; }, release() {},
    async query(sql, params = []) { return answer(sql, params); },
    async execute(sql, params = []) { return answer(sql, params); },
  };
  const pool = {
    pool: { on() {} }, async getConnection() { return connection; },
    async query(sql, params) { return answer(sql, params || []); }, async execute(sql, params) { return answer(sql, params || []); }, async end() {},
  };
  const original = mysql.createPool;
  try {
    mysql.createPool = () => pool;
    const store = createMysqlStore({ host: '127.0.0.1', user: 'root', database: 'test' });
    await run(store, log);
  } finally {
    mysql.createPool = original;
  }
}

const paid = base({ id: 'paid', initialStatus: 'available', requirements: { xu: 100, items: [{ itemId: 'STONE_LINH_TRUNG', amount: 2, name: 'Trung Phẩm Linh Thạch' }] } });

test('a hidden quest cannot be newly accepted', async () => {
  await withStore({ xu: 300, stones: 5 }, async (store, log) => {
    await assert.rejects(store.questAction('u1', 'quest-accept-00', 'paid', 'accept', [{ ...paid, hidden: true }], items), { code: 'QUEST_NOT_FOUND' });
    assert.equal(log.writes.some((write) => /UPDATE wallets|UPDATE player_quests/.test(write.sql)), false);
  });
});

test('accepting a paid quest charges xu and items once the requirements are met', async () => {
  await withStore({ xu: 300, stones: 5 }, async (store, log) => {
    const outcome = await store.questAction('u1', 'quest-accept-01', 'paid', 'accept', [paid], items);
    assert.equal(outcome.result.ok, true);
    assert.ok(outcome.result.player, 'trả túi và xu mới cho client');
    assert.deepEqual(log.writes.find((write) => write.sql.startsWith('UPDATE wallets')).params, [200, 'p1']);
    assert.deepEqual(log.writes.find((write) => write.sql.startsWith('UPDATE inventory_items SET quantity = quantity -')).params, [2, 'inv1']);
    assert.ok(log.writes.some((write) => write.sql.includes('currency_ledger') && write.params.includes('QUEST_COST')));
    assert.equal(log.commits, 1);
  });
});

test('an unmet requirement rolls back without charging anything', async () => {
  await withStore({ xu: 300, stones: 1 }, async (store, log) => {
    await assert.rejects(store.questAction('u1', 'quest-accept-02', 'paid', 'accept', [paid], items), { code: 'QUEST_REQUIREMENT_UNMET' });
    assert.equal(log.writes.some((write) => /UPDATE wallets|currency_ledger|inventory_items|UPDATE player_quests/.test(write.sql)), false);
    assert.equal(log.rollbacks, 1);
  });
});

test('combat power requirement uses the calculator supplied by the player service', async () => {
  const gated = base({ id: 'paid', initialStatus: 'available', requirements: { minCombatPower: 1000 } });
  await withStore({ xu: 0, stones: 0 }, async (store) => {
    await assert.rejects(store.questAction('u1', 'quest-accept-03', 'paid', 'accept', [gated], items, null, () => 999), { code: 'QUEST_REQUIREMENT_UNMET' });
    const outcome = await store.questAction('u1', 'quest-accept-04', 'paid', 'accept', [gated], items, null, () => 1000);
    assert.equal(outcome.result.ok, true);
  });
});
