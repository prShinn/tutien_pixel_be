'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCatalogService } = require('../src/catalog/catalog-service');
const { createWorldService } = require('../src/world/world-service');
const { validateQuestDefinition } = require('../src/quests/quest-service');
const { QUEST_DEFINITIONS, PROGRESSION_GATES, makeSnapshot } = require('../src/quests/quest-catalog');
const { areaResolver, bindAreas, findRoute } = require('../src/quests/quest-areas');
const { makeMap, fakeSocket, makeHarness, send } = require('./helpers/realtime-harness');

const catalog = createCatalogService();
const items = catalog.listItems();
const world = createWorldService();
const summaries = world.listSummaries();
const getWorld = (code) => world.getByCode(code);
const resolve = areaResolver(world, catalog);
const quest = (over = {}) => ({
  id: 'area-quest', category: 'side', title: 'Việc vặt', giver: 'A', location: '', summary: 'Mô tả', objective: 'Diệt yêu',
  target: 3, initialProgress: 0, initialStatus: 'available', eventType: 'monster_kill', rewards: [], ...over,
});
const validate = (over) => validateQuestDefinition(quest(over), items, summaries, catalog.listMonsters(), null, getWorld);

test('every built-in objective quest resolves to a destination on a published map', () => {
  for (const definition of QUEST_DEFINITIONS) {
    if (definition.eventType === 'reach_realm') continue;
    const destination = resolve(definition);
    assert.ok(destination && world.getByCode(destination.mapCode), definition.id);
    if (definition.eventType === 'monster_kill') assert.ok(Number.isFinite(destination.x), `${definition.id} cần bãi quái`);
  }
});

test('an area chosen from the map data names the location and rejects unknown or conflicting choices', () => {
  const map = world.getByCode('thanh_van_ngoai_vuc');
  const pack = map.monsterSpawns[0];
  const saved = validate({ location: 'chữ cũ', area: { mapCode: map.code, packId: pack.packId } });
  assert.equal(saved.location, map.tenMap);
  assert.deepEqual([resolve(saved).x, resolve(saved).y], [pack.centerX, pack.centerY]);
  assert.equal(validate({ area: null, targetMapCode: map.code }).location, map.tenMap);
  assert.equal(validate({ area: null }).location, 'Mọi nơi');
  assert.throws(() => validate({ area: { mapCode: 'khong_co' } }), { code: 'INVALID_QUEST_AREA' });
  assert.throws(() => validate({ area: { mapCode: map.code, packId: 'KHONG_CO' } }), { code: 'INVALID_QUEST_AREA' });
  assert.throws(() => validate({ area: { mapCode: map.code }, targetMapCode: 'binh_nguyen' }), { code: 'INVALID_QUEST_AREA' });
  assert.equal(resolve({ ...saved, area: { mapCode: map.code, packId: 'DA_XOA' } }).mapCode, map.code, 'bãi bị xóa thì vẫn về đúng bản đồ');
});

test('the destination is only sent while the objective is being worked on', () => {
  const definitions = bindAreas([quest({ location: 'x', targetMonsterId: 'HOANG_SOI' })], world, catalog);
  const at = (status) => makeSnapshot({ revision: 1 }, [{ questId: 'area-quest', status, progress: 0 }], definitions).quests[0].destination;
  assert.ok(Number.isFinite(at('active').x));
  assert.equal(at('ready'), null);
  assert.equal(at('available'), null);
});

test('routes follow portals and stop at locked gates', () => {
  const start = world.getDefault().code;
  const open = findRoute(world, start, 'thanh_van_son_coc', null, PROGRESSION_GATES);
  assert.ok(open.first && open.hops >= 1);
  const locked = findRoute(world, start, 'thanh_van_son_coc', () => false, PROGRESSION_GATES);
  assert.equal(locked.first, null);
  assert.ok(locked.blocked?.questId);
});

test('world.route answers with the next portal from the server-side map', async (t) => {
  const field = { ...makeMap('field'), portals: [{ x: 5, y: 6, toMap: 'cave' }] };
  const cave = { ...makeMap('cave'), portals: [{ x: 1, y: 1, toMap: 'deep', requiredQuestId: 'q1' }] };
  const harness = makeHarness({ maps: [['field', field], ['cave', cave], ['deep', makeMap('deep')], ['lost', makeMap('lost')]] });
  t.after(() => harness.gameplay.close());
  harness.quests.snapshot = async () => ({ quests: [{ id: 'q1', status: 'active' }] });
  const socket = fakeSocket();
  await send(harness.gameplay, socket, 'route_join', 'world.join');
  const near = (await send(harness.gameplay, socket, 'route_cave', 'world.route', { mapCode: 'cave' })).result;
  assert.deepEqual([near.next.x, near.next.y, near.next.toMap, near.hops], [5, 6, 'cave', 1]);
  assert.equal((await send(harness.gameplay, socket, 'route_here', 'world.route', { mapCode: 'field' })).result.arrived, true);
  await assert.rejects(send(harness.gameplay, socket, 'route_lock', 'world.route', { mapCode: 'deep' }), { code: 'PORTAL_LOCKED' });
  await assert.rejects(send(harness.gameplay, socket, 'route_none', 'world.route', { mapCode: 'lost' }), { code: 'ROUTE_NOT_FOUND' });
  await assert.rejects(send(harness.gameplay, socket, 'route_bad', 'world.route', { mapCode: 'ghost' }), { code: 'WORLD_NOT_FOUND' });
});
