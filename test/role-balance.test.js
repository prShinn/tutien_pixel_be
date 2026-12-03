'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoleBalance, parseRoleBalance, scaleReward, scaleQuestReward } = require('../src/data/role-balance');
const { createCatalogService } = require('../src/catalog/catalog-service');
const { createAdminContentService } = require('../src/admin/admin-content-service');
const { createQuestService } = require('../src/quests/quest-service');
const { createInventoryService } = require('../src/inventory/inventory-service');
const { makeMap, makePlayer, fakeSocket, makeHarness, send } = require('./helpers/realtime-harness');

test('rewards stay unchanged without overrides and PvP is damped by default', () => {
  const roles = createRoleBalance();
  assert.deepEqual(roles.reward('MAGE'), { tuVi: 1, xu: 1, dropRate: 1 });
  assert.deepEqual(roles.pvp(), { damage: 0.45, heal: 0.6 });
});

test('a profession override inherits every other field, and a broken record falls back to the default', (t) => {
  const roles = createRoleBalance();
  roles.apply('default', { data: { id: 'default', reward: { xu: 1.2 } } });
  roles.apply('MAGE', { data: { id: 'MAGE', reward: { tuVi: 1.1 } } });
  assert.deepEqual(roles.reward('MAGE'), { tuVi: 1.1, xu: 1.2, dropRate: 1 });
  assert.equal(roles.reward('ARCHER').tuVi, 1);
  t.mock.method(process.stderr, 'write', () => true);
  roles.apply('MAGE', { data: { id: 'MAGE', reward: { tuVi: 99 } } });
  assert.equal(roles.reward('MAGE').tuVi, 1);
});

test('invalid role settings are rejected', () => {
  for (const input of [
    { id: 'NINJA' }, { id: 'MAGE', reward: { tuVi: 2 } }, { id: 'MAGE', reward: { tuVi: '1' } },
    { id: 'MAGE', reward: { gem: 1 } }, { id: 'MAGE', pvp: { damage: 0.5 } }, { id: 'default', pvp: { damage: NaN } },
    { id: 'MAGE', extra: {} }, { id: 'MAGE', combat: [] },
  ]) assert.throws(() => parseRoleBalance(input), { code: 'INVALID_ROLE_BALANCE' }, JSON.stringify(input));
});

test('reward scaling rounds down but never wipes out a positive reward', () => {
  assert.equal(scaleReward(100, 1.1), 110);
  assert.equal(scaleReward(1, 0.5), 1);
  assert.equal(scaleReward(0, 1.5), 0);
  assert.deepEqual(scaleQuestReward({ type: 'tuVi', amount: 120, label: '120 Tu Vi' }, 0.5), { type: 'tuVi', amount: 60, label: '60 Tu Vi' });
});

test('admin edits are validated, merged per section and applied to the live catalog', async () => {
  const catalog = createCatalogService();
  const saved = new Map();
  let version = 0;
  const store = {
    getAdminContentRecord: async (_collection, id) => saved.get(id) || null,
    listAdminContentRecords: async () => [...saved.values()],
    async mutateAdminContent(_actor, _collection, id, data) {
      version += 1;
      const record = { id, data, version, deleted: false };
      saved.set(id, record);
      return record;
    },
  };
  const admin = createAdminContentService({ store, catalog, world: {}, quests: {} });
  await admin.update('roleBalance', 'MAGE', { reward: { tuVi: 1.1 } }, 'admin', 'role-edit-0001');
  await admin.update('roleBalance', 'MAGE', { reward: { xu: 1.2 } }, 'admin', 'role-edit-0002');
  assert.deepEqual(catalog.roleBalance.reward('MAGE'), { tuVi: 1.1, xu: 1.2, dropRate: 1 });
  await assert.rejects(admin.update('roleBalance', 'MAGE', { reward: { tuVi: 9 } }, 'admin', 'role-edit-0003'), { code: 'INVALID_ROLE_BALANCE' });
  // null bỏ ghi đè: nghề quay về kế thừa default.
  await admin.update('roleBalance', 'default', { reward: { xu: 1.4 } }, 'admin', 'role-edit-0005');
  await admin.update('roleBalance', 'MAGE', { reward: { xu: null } }, 'admin', 'role-edit-0006');
  assert.deepEqual(catalog.roleBalance.reward('MAGE'), { tuVi: 1.1, xu: 1.4, dropRate: 1 });
  await assert.rejects(admin.remove('roleBalance', 'MAGE', 'admin', 'role-edit-0004'), { code: 'CONTENT_READ_ONLY' });
});

test('quest and absorb services hand the live reward rates to the store', async () => {
  const catalog = createCatalogService();
  catalog.applyAdminRecord('roleBalance', 'MAGE', { data: { id: 'MAGE', reward: { tuVi: 1.3 } }, version: 1 });
  const seen = [];
  const stop = new Error('stop');
  const store = {
    async questAction(...args) { seen.push(args[6]('MAGE').tuVi); throw stop; },
    async useInventoryItem(...args) { seen.push(args[6]('MAGE').tuVi); throw stop; },
  };
  const quests = createQuestService({ store, catalog, world: { listSummaries: () => [] } });
  await assert.rejects(quests.mutate('u1', 'role-claim-01', 'q1', 'claim'), /stop/);
  const absorbable = catalog.listItems().find((item) => Number(item.effect?.tuVi || item.tuVi || 0) > 0 || String(item.type).toUpperCase() === 'STONE');
  const inventory = createInventoryService({ store, catalog, players: {} });
  await assert.rejects(inventory.absorb('u1', 'role-absorb-01', absorbable.id, 1), /stop/);
  assert.deepEqual(seen, [1.3, 1.3]);
});

async function pvpDamage(t, roleBalance) {
  const attacker = makePlayer({ userId: 'user_test', profession: 'MELEE', pkMode: 'TAN_SAT' });
  const defender = makePlayer({ id: 'plr_b', userId: 'user_b', name: 'Bi', profession: 'MAGE', hp: 100000, maxHp: 100000, derivedStats: { pDef: 0, mDef: 0, evasion: 0 } });
  const harness = makeHarness({ player: attacker, maps: [['field', makeMap('field')]], roleBalance });
  t.after(() => harness.gameplay.close());
  harness.players.snapshot = async (userId) => structuredClone(userId === 'user_b' ? defender : attacker);
  let dealt = 0;
  harness.store.updateVitals = async (userId, _requestId, action, changes) => {
    if (action === 'PVP_ATTACK') dealt = -changes.hp;
    return { result: { hp: 100000 - dealt, mp: 50 } };
  };
  harness.store.markPkCombat = async () => new Date().toISOString();
  const first = fakeSocket('sock_a');
  const second = fakeSocket('sock_b');
  second.auth = { sub: 'user_b', username: 'bi', role: 'PLAYER' };
  await send(harness.gameplay, first, 'pvp_join_aa', 'world.join');
  await send(harness.gameplay, second, 'pvp_join_bb', 'world.join');
  await send(harness.gameplay, first, 'pvp_hit_0001', 'combat.attack', { targetId: 'sock_b', targetType: 'player', mapCode: 'field' });
  return dealt;
}

test('PvP damage follows the configured multiplier', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const full = createRoleBalance();
  full.apply('default', { data: { id: 'default', pvp: { damage: 1 } } });
  const raw = await pvpDamage(t, full);
  const damped = await pvpDamage(t, createRoleBalance());
  assert.ok(raw > 4, `raw ${raw}`);
  assert.equal(damped, Math.max(1, Math.round(raw * 0.45)));
});

test('a burn tick follows the attacker profession PvE multiplier', async (t) => {
  t.mock.method(Math, 'random', () => 0.99);
  const burnValue = async (rate) => {
    const roles = createRoleBalance();
    roles.apply('MAGE', { data: { id: 'MAGE', combat: { pveDamage: rate } } });
    const field = makeMap('field', {
      monsters: [{ id: 'MOB', code: 'MOB', name: 'Mob', hp: 100000, maxHp: 100000, def: 0, atk: 1, speed: 0.5 }],
      monsterSpawns: [{ packId: 'PACK', templateId: 'MOB', centerX: 2, centerY: 1, count: 1, radius: 1, aggroRange: 1 }],
    });
    field.rules = { monsterPacksOnly: true };
    const skill = { code: 'TEST_BURN', name: 'Burn', linhCan: 'ANY', profession: 'MAGE', category: 'ACTIVE', type: 'MAGIC', satThuong: 1, range: 9, mpTieuHao: 0, hoiChieu: 1, effect: 'burn', effectVal: 20, thoiGianBuff: 5 };
    const harness = makeHarness({
      player: makePlayer({ linhCan: 'HOA', profession: 'MAGE', learnedSkills: ['TEST_BURN'], equippedSkills: ['TEST_BURN'] }),
      maps: [['field', field]], skills: [skill], roleBalance: roles,
    });
    t.after(() => harness.gameplay.close());
    const socket = fakeSocket();
    await send(harness.gameplay, socket, 'burn_join_01', 'world.join');
    await send(harness.gameplay, socket, 'burn_cast_01', 'combat.attack', { targetId: 'PACK_0', mapCode: 'field', skillCode: 'TEST_BURN' });
    const update = harness.broadcastEvents.filter((event) => event.name === 'monster_update').at(-1);
    return update.payload.monsters[0].statusEffects.find((effect) => effect.type === 'burn').value;
  };
  assert.equal(await burnValue(0.5), (await burnValue(1)) * 0.5);
});
