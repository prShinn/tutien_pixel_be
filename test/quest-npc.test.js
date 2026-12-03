'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCatalogService } = require('../src/catalog/catalog-service');
const { createWorldService } = require('../src/world/world-service');
const { createQuestService, validateQuestDefinition } = require('../src/quests/quest-service');
const { makeSnapshot, QUEST_DEFINITIONS } = require('../src/quests/quest-catalog');
const { npcDirectory, lockedQuestNpcs } = require('../src/quests/quest-npcs');
const { createAdminWorldService } = require('../src/admin/admin-world-service');
const { makeMap, fakeSocket, makeHarness, send } = require('./helpers/realtime-harness');

const catalog = createCatalogService();
const items = catalog.listItems();
const world = createWorldService();
const directory = npcDirectory(world);
const quest = (over = {}) => ({
  id: 'npc-quest', category: 'side', title: 'Việc vặt', giver: '', location: '', summary: 'Mô tả', objective: 'Diệt yêu',
  target: 3, initialProgress: 0, initialStatus: 'available', eventType: 'monster_kill', rewards: [],
  giverNpcId: 'npc_truong_thon', ...over,
});

test('every built-in quest points at an NPC that exists on a published map', () => {
  for (const definition of QUEST_DEFINITIONS) {
    assert.ok(directory.has(definition.giverNpcId), `${definition.id} giver`);
    if (definition.turnInNpcId) assert.ok(directory.has(definition.turnInNpcId), `${definition.id} turn-in`);
  }
});

test('quest NPCs are validated and fill in the giver name', () => {
  const saved = validateQuestDefinition(quest(), items, [], [], directory);
  assert.equal(saved.giver, directory.get('npc_truong_thon').name);
  assert.equal(saved.location, directory.get('npc_truong_thon').mapName);
  assert.throws(() => validateQuestDefinition(quest({ giverNpcId: 'npc_khong_co' }), items, [], [], directory), { code: 'INVALID_QUEST_NPC' });
  assert.throws(() => validateQuestDefinition(quest({ giverNpcId: null, turnInNpcId: 'npc_an_cu', giver: 'A', location: 'B' }), items, [], [], directory), { code: 'INVALID_QUEST_NPC' });
  assert.throws(() => validateQuestDefinition(quest({ category: 'secret', giverNpcId: null, giver: 'A', location: 'B' }), items, [], [], directory), { code: 'INVALID_QUEST_NPC' });
  const secret = validateQuestDefinition(quest({ category: 'secret', initialStatus: 'active', initialProgress: 2 }), items, [], [], directory);
  assert.deepEqual([secret.initialStatus, secret.initialProgress], ['available', 0]);
});

const npc = (id) => ({ id, name: id, mapCode: 'field', mapName: 'Đồng', x: 1, y: 1 });
const secret = (over = {}) => ({ ...quest({ id: 'secret', category: 'secret', requirements: { minRealm: 3, xu: 999 } }), npc: { giver: npc('a'), turnIn: npc('b') }, ...over });
const view = (states, context, realm = 3) => makeSnapshot({ revision: 1 }, states, [secret()], realm, context).quests;

test('a secret quest only shows while talking to its giver with the realm requirement met', () => {
  assert.equal(view([], {}).length, 0, 'không lộ trong sổ');
  assert.equal(view([], { revealNpcId: 'b' }).length, 0, 'NPC trả không phải NPC giao');
  assert.equal(view([], { revealNpcId: 'a' }, 2).length, 0, 'chưa đủ cảnh giới');
  assert.equal(view([], { revealNpcId: 'a' }).length, 1, 'thiếu phí vẫn lộ để người chơi biết giá');
  assert.equal(view([{ questId: 'secret', status: 'active', progress: 0 }], {}).length, 1, 'đã nhận thì vào sổ');
});

function serviceHarness() {
  const calls = [];
  const states = [];
  const store = {
    async questSnapshot(_userId, definitions, _power, revealNpcId) { return makeSnapshot({ revision: 1 }, states, definitions, 13, { revealNpcId, xu: 0 }); },
    async questAction(_userId, _requestId, questId, action) { calls.push([questId, action]); return { result: { ok: true } }; },
  };
  return { calls, states, quests: createQuestService({ store, catalog, world }) };
}

test('accept and claim need the right NPC; tracking and unbound calls do not', async () => {
  const { quests, calls } = serviceHarness();
  const id = 'novice-04-enter-forest';
  await assert.rejects(quests.mutate('u', 'quest-npc-0001', id, 'accept'), { code: 'QUEST_NPC_REQUIRED' });
  await assert.rejects(quests.mutate('u', 'quest-npc-0002', id, 'accept', { npcId: 'npc_lam_tuan_su' }), { code: 'QUEST_NPC_REQUIRED' });
  await assert.rejects(quests.mutate('u', 'quest-npc-0003', id, 'claim', { npcId: 'npc_tien_tram' }), { code: 'QUEST_NPC_REQUIRED' });
  await quests.mutate('u', 'quest-npc-0004', id, 'accept', { npcId: 'npc_tien_tram' });
  await quests.mutate('u', 'quest-npc-0005', id, 'claim', { npcId: 'npc_lam_tuan_su' });
  await quests.mutate('u', 'quest-npc-0006', id, 'track');
  assert.deepEqual(calls.map((call) => call[1]), ['accept', 'claim', 'track']);
});

test('talking to an NPC lists what can be accepted or turned in there', async () => {
  const { quests, states } = serviceHarness();
  states.push({ questId: 'novice-03-spirit-stones', status: 'completed', progress: 3 }, { questId: 'novice-04-enter-forest', status: 'ready', progress: 1 });
  const at = async (npcId) => (await quests.talk('u', npcId)).quests.map((entry) => entry.id);
  assert.ok((await at('npc_lam_tuan_su')).includes('novice-04-enter-forest'));
  assert.ok(!(await at('npc_tien_tram')).includes('novice-04-enter-forest'));
});

test('quest commands are refused unless the player stands next to the NPC', async (t) => {
  const field = { ...makeMap('field'), w: 200, h: 200, npcs: [{ id: 'near', name: 'Gần', type: 'dialog', x: 3, y: 3 }, { id: 'far', name: 'Xa', type: 'dialog', x: 150, y: 150 }, { id: 'box', name: 'Rương', type: 'chest', x: 2, y: 2 }] };
  const harness = makeHarness({ maps: [['field', field]] });
  t.after(() => harness.gameplay.close());
  const seen = [];
  harness.quests.talk = async (_user, npcId) => ({ npcId, quests: [] });
  harness.quests.mutate = async (_user, _request, questId, action, options) => { seen.push([questId, action, options.npcId]); return { ok: true }; };
  const socket = fakeSocket();
  await send(harness.gameplay, socket, 'quest_npc_join', 'world.join');
  assert.equal((await send(harness.gameplay, socket, 'quest_npc_talk', 'quest.talk', { npcId: 'near' })).result.npcId, 'near');
  for (const [index, npcId] of ['far', 'box', 'ghost'].entries()) {
    await assert.rejects(send(harness.gameplay, socket, `quest_npc_bad_${index}`, 'quest.accept', { npcId, questId: 'q1' }), { code: 'NPC_OUT_OF_RANGE' });
  }
  await send(harness.gameplay, socket, 'quest_npc_claim', 'quest.claim', { npcId: 'near', questId: 'q1' });
  await send(harness.gameplay, socket, 'quest_npc_claim', 'quest.claim', { npcId: 'near', questId: 'q1' });
  assert.deepEqual(seen, [['q1', 'claim', 'near']], 'gửi lại cùng requestId không chạy lần hai');
});

test('a world cannot drop, disable or unpublish an NPC that quests depend on', async () => {
  const worlds = createWorldService();
  const store = { async saveAdminWorlds(_actor, documents) { return documents; }, async deleteAdminWorld() {} };
  const quests = { list: () => [quest({ giverNpcId: 'npc_an_cu', title: 'Việc của ẩn sĩ' })] };
  const service = createAdminWorldService({ store, world: worlds, quests });
  const code = npcDirectory(worlds).get('npc_an_cu').mapCode;
  const npcs = worlds.getByCode(code).npcs;
  const blocked = (input) => assert.rejects(service.update(code, input, 'admin'), (error) => error.details.errors.some((message) => message.includes('Việc của ẩn sĩ')));
  await blocked({ npcs: npcs.filter((entry) => entry.id !== 'npc_an_cu') });
  await blocked({ npcs: npcs.map((entry) => (entry.id === 'npc_an_cu' ? { ...entry, enabled: false } : entry)) });
  await blocked({ status: 'DRAFT' });
});

test('an NPC hidden behind the gate its own quest opens is reported', () => {
  const map = (code, npcs, portals = [], isDefault = false) => ({ code, npcs, portals, isDefault });
  const person = (id) => ({ id, type: 'dialog' });
  const maps = [map('a', [person('home')], [{ toMap: 'b', requiredQuestId: 'q1' }], true), map('b', [person('beyond')])];
  const locked = (over, extra = []) => [...lockedQuestNpcs([{ id: 'q1', title: 'Mở cổng', giverNpcId: 'home', ...over }, ...extra], maps).keys()];
  assert.deepEqual(locked({}), []);
  assert.deepEqual(locked({ turnInNpcId: 'beyond' }), [], 'cổng mở khi ready nên trả bên kia vẫn được');
  assert.deepEqual(locked({ giverNpcId: 'beyond' }), ['q1']);
  assert.deepEqual(locked({}, [{ id: 'q0', title: 'Trước', giverNpcId: 'beyond' }]), []);
  assert.deepEqual([...lockedQuestNpcs([{ id: 'q0', title: 'Trước', giverNpcId: 'beyond' }, { id: 'q1', title: 'Sau', giverNpcId: 'home', requiresQuestId: 'q0' }], maps).keys()], ['q0']);
});

test('secret quests cannot be probed or taken without their giver', async () => {
  const definition = quest({ id: 'bi-an', category: 'secret', giverNpcId: 'npc_khong_con', giver: 'A', location: 'B' });
  const service = createQuestService({ store: { async questAction() { assert.fail('không được tới kho'); } }, catalog, world, initialOverrides: [{ id: 'bi-an', data: definition }] });
  await assert.rejects(service.mutate('u', 'secret-probe-01', 'bi-an', 'accept'), { code: 'QUEST_NOT_FOUND' });
});
