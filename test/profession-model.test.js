'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCatalogService } = require('../src/catalog/catalog-service');
const { createSkillService } = require('../src/skills/skill-service');
const { createPlayerService } = require('../src/player');
const { createShopService } = require('../src/shop');
const { PROFESSIONS } = require('../src/data/profession-skills');
const { imbueFor, imbuedVfxForm } = require('../src/skills/root-imbue');
const { makeMap, makePlayer, fakeSocket, makeHarness, send } = require('./helpers/realtime-harness');

// Mô hình A: nghề quyết định bộ kỹ năng; linh căn chỉ ấn hệ (sát thương/hiệu ứng lên mục tiêu) + nội tại.

const catalog = createCatalogService();
const allSkills = catalog.listSkills();
const byCode = new Map(allSkills.map((skill) => [skill.code, skill]));
const kit = (profession) => allSkills.filter((skill) => skill.profession === profession && skill.linhCan === 'ANY');

test('each profession has one basic strike and six root-agnostic skills unlocked by realm', () => {
  for (const profession of Object.keys(PROFESSIONS)) {
    assert.equal(byCode.get(`NGU_HANH_${profession}`)?.linhCan, 'COMMON', `${profession} basic`);
    const skills = kit(profession);
    assert.equal(skills.length, 6, `${profession} kit size`);
    assert.deepEqual(skills.map((skill) => skill.tier), [1, 1, 2, 3, 4, 5]);
  }
  assert.equal(allSkills.filter((skill) => /^(MELEE|ARCHER|MAGE)_[A-Z]+_\d$/.test(skill.code)).length, 0, 'profession x root matrix is gone');
});

test('PlayerDTO keeps only profession skills in slots, grants the root passive and describes the root imbue', () => {
  const player = catalog.decoratePlayer({
    linhCan: 'THUY',
    profession: 'MAGE',
    learnedSkills: ['PS_LINH_QUANG', 'PS_LINH_BAO', 'CB_LIET_NGUYET', 'BANG_TIEN'],
    equippedSkills: ['PS_LINH_QUANG', 'CB_LIET_NGUYET', 'BANG_TIEN', 'PS_LINH_BAO'],
    equipment: {},
    stats: { str: 5, agi: 5, vit: 5, ene: 5 },
  });
  assert.deepEqual(player.equippedSkills, ['PS_LINH_QUANG', 'PS_LINH_BAO'], 'other professions and legacy root skills are dropped');
  assert.deepEqual(player.skills.map((skill) => skill.code), ['NGU_HANH_MAGE', 'PS_LINH_QUANG', 'PS_LINH_BAO']);
  assert.equal(player.rootImbue.linhCan, 'THUY');
  assert.equal(player.rootImbue.effect, 'slow');

  const withoutPassive = catalog.decoratePlayer({ linhCan: 'THUY', profession: 'MAGE', learnedSkills: [], equippedSkills: [], equipment: {}, stats: { str: 5, agi: 5, vit: 5, ene: 5 }, maxHp: 100, maxMp: 50 });
  const learnedPassive = allSkills.find((skill) => skill.category === 'PASSIVE' && skill.linhCan === 'THUY').code;
  const withPassive = catalog.decoratePlayer({ linhCan: 'THUY', profession: 'MAGE', learnedSkills: [learnedPassive], equippedSkills: [], equipment: {}, stats: { str: 5, agi: 5, vit: 5, ene: 5 }, maxHp: 100, maxMp: 50 });
  assert.equal(withoutPassive.combatPower, withPassive.combatPower, 'root passive applies without being learned');
});

test('root imbue only rides on damaging profession skills, and vfx changes per root when flagged', () => {
  assert.equal(imbueFor(byCode.get('CB_LIET_NGUYET'), 'HOA').effect, 'burn');
  assert.equal(imbueFor(byCode.get('NGU_HANH_MELEE'), 'HOA'), null, 'basic strike only uses affinity');
  assert.equal(imbueFor(byCode.get('CB_THIET_HO'), 'HOA'), null, 'buff skills are not imbued');
  assert.equal(imbueFor(byCode.get('KIM_KICH'), 'KIM'), null, 'legacy root skills are not imbued');
  assert.equal(imbuedVfxForm(byCode.get('PS_THIEN_DIA'), 'HOA'), 'fire-lotus');
  assert.equal(imbuedVfxForm(byCode.get('PS_LINH_QUANG'), 'HOA'), 'fireball');
});

function skillService({ linhCan = 'LOI', profession = 'MELEE' } = {}) {
  const calls = [];
  const store = { async equipSkills(_userId, _requestId, skillCodes) { calls.push(skillCodes); return { result: { equippedSkills: skillCodes } }; } };
  const players = { snapshot: async () => ({ linhCan, profession, canhGioi: { stt: 9 }, equipment: {} }) };
  return { service: createSkillService({ store, catalog, players }), calls };
}

test('any root can equip four skills of its own profession, never another profession or legacy root skills', async () => {
  const { service, calls } = skillService();
  const picked = kit('MELEE').slice(2, 6).map((skill) => skill.code);
  const result = await service.equip('u1', { requestId: 'prof-equip-01', skillCodes: picked });
  assert.deepEqual(calls, [picked]);
  assert.deepEqual(result.skills.map((skill) => skill.code), ['NGU_HANH_MELEE', ...picked]);
  await assert.rejects(service.equip('u1', { requestId: 'prof-equip-02', skillCodes: ['CT_LIEN_CHAU'] }), { code: 'SKILL_PROFESSION_MISMATCH' });
  await assert.rejects(service.equip('u1', { requestId: 'prof-equip-03', skillCodes: ['LOI_KICH'] }), { code: 'SKILL_PROFESSION_MISMATCH' });
});

test('in combat a profession skill applies the root imbue while the basic strike does not', async (t) => {
  const field = makeMap('field', {
    monsters: [{ id: 'MOB', code: 'MOB', name: 'Mob', hp: 100000, maxHp: 100000, def: 0, atk: 1, speed: 0.5 }],
    monsterSpawns: [{ packId: 'PACK', templateId: 'MOB', centerX: 2, centerY: 1, count: 1, radius: 1, aggroRange: 1 }],
  });
  field.rules = { monsterPacksOnly: true };
  const skills = allSkills.filter((skill) => ['NGU_HANH_MELEE', 'CB_BACH_BO'].includes(skill.code));
  const harness = makeHarness({
    maps: [['field', field]],
    player: makePlayer({ linhCan: 'HOA', profession: 'MELEE', mp: 50, learnedSkills: ['CB_BACH_BO'], equippedSkills: ['CB_BACH_BO'] }),
    skills,
  });
  t.after(() => harness.gameplay.close());
  const socket = fakeSocket();
  await send(harness.gameplay, socket, 'imbue_join_01', 'world.join');

  const basic = await send(harness.gameplay, socket, 'imbue_hit_01', 'combat.attack', { targetId: 'PACK_0', mapCode: 'field', skillCode: 'NGU_HANH_MELEE' });
  assert.equal(basic.result.imbue, undefined);
  const imbued = await send(harness.gameplay, socket, 'imbue_hit_02', 'combat.attack', { targetId: 'PACK_0', mapCode: 'field', skillCode: 'CB_BACH_BO' });
  assert.deepEqual(imbued.result.imbue, { linhCan: 'HOA', label: 'Thiêu đốt', effect: 'burn' });
  const updates = harness.broadcastEvents.filter((event) => event.name === 'monster_update');
  const statuses = updates.at(-1).payload.monsters[0].statusEffects.map((effect) => effect.type);
  assert.ok(statuses.includes('burn'), `burn applied, got ${statuses}`);
});

test('legacy characters choose a profession once; a weapon of another profession is sent to the bag', async () => {
  const calls = [];
  const snapshotFor = (overrides) => ({
    userId: 'u1', name: 'Cu', linhCan: 'KIM', profession: null, realmCode: 'LUYEN_THE', realmStage: 1, mapCode: 'start',
    learnedSkills: [], equippedSkills: [], equipment: { weapon: 'WEAPON_KIEM_GO' }, stats: { str: 5, agi: 5, vit: 5, ene: 5 }, ...overrides,
  });
  let current = snapshotFor({});
  const replays = new Map();
  const store = {
    playerSnapshot: async () => current,
    async chooseProfession(userId, requestId, profession, payload) {
      if (replays.has(requestId)) return replays.get(requestId);
      if (current.profession) throw Object.assign(new Error('Nhân vật đã chọn nghề'), { code: 'PROFESSION_ALREADY_SET' });
      calls.push({ profession, ...payload });
      const outcome = { player: { ...current, profession }, result: { profession, ...payload } };
      replays.set(requestId, outcome);
      return outcome;
    },
  };
  const world = { getDefault: () => ({ code: 'start', spawnX: 1, spawnY: 1, jsonMap: [[0, 0], [0, 0]] }), getByCode: () => ({ code: 'start' }) };
  const players = createPlayerService({ store, catalog, world });

  await assert.rejects(players.chooseProfession('u1', { requestId: 'choose-prof-00', profession: 'NINJA' }), { code: 'INVALID_PROFESSION' });
  const archer = await players.chooseProfession('u1', { requestId: 'choose-prof-01', profession: 'archer' });
  assert.equal(archer.player.profession, 'ARCHER');
  assert.equal(calls[0].unequipWeaponCode, 'WEAPON_KIEM_GO', 'a sword is not an archer weapon');
  assert.deepEqual(calls[0].equippedSkills, ['CT_LIEN_CHAU', 'CT_XUYEN_PHONG']);

  await players.chooseProfession('u1', { requestId: 'choose-prof-02', profession: 'MELEE' });
  assert.equal(calls[1].unequipWeaponCode, null, 'a sword stays equipped for a warrior');

  current = snapshotFor({ profession: 'MELEE' });
  const replay = await players.chooseProfession('u1', { requestId: 'choose-prof-02', profession: 'MELEE' });
  assert.equal(replay.player.profession, 'MELEE', 'a retry with the same requestId replays the committed result');
  await assert.rejects(players.chooseProfession('u1', { requestId: 'choose-prof-03', profession: 'MAGE' }), { code: 'PROFESSION_ALREADY_SET' });
});

test('hammers and maces are retired: not buyable, never dropped, not equippable', async () => {
  const retired = catalog.listItems().filter((item) => item.retired).map((item) => item.id).sort();
  assert.deepEqual(retired, ['THO_WEAPON_DIA_CUI_THUONG', 'WEAPON_BUA_DONG', 'WEAPON_CHUY_SAT']);
  const shop = createShopService({ store: { buyItem: async () => { throw new Error('must not reach store'); } }, catalog, players: {} });
  await assert.rejects(shop.buy('u1', 'retired-buy-01', 'WEAPON_BUA_DONG', 1), { code: 'ITEM_NOT_BUYABLE' });
});

async function imbuedHit(t, { linhCan, skillCode }) {
  const field = makeMap('field', {
    monsters: [{ id: 'MOB', code: 'MOB', name: 'Mob', hp: 100000, maxHp: 100000, def: 0, atk: 1, speed: 0.5 }],
    monsterSpawns: [{ packId: 'PACK', templateId: 'MOB', centerX: 2, centerY: 1, count: 1, radius: 1, aggroRange: 1 }],
  });
  field.rules = { monsterPacksOnly: true };
  const profession = byCode.get(skillCode).profession;
  const harness = makeHarness({
    maps: [['field', field]],
    player: makePlayer({ linhCan, profession, mp: 80, learnedSkills: [skillCode], equippedSkills: [skillCode], canhGioi: { stt: 9 } }),
    skills: allSkills.filter((skill) => skill.code === skillCode),
  });
  t.after(() => harness.gameplay.close());
  const socket = fakeSocket();
  await send(harness.gameplay, socket, `hit_join_${skillCode}`, 'world.join');
  const before = Date.now();
  await send(harness.gameplay, socket, `hit_cast_${skillCode}`, 'combat.attack', { targetId: 'PACK_0', mapCode: 'field', skillCode });
  const updates = harness.broadcastEvents.filter((event) => event.name === 'monster_update');
  return { before, statuses: updates.at(-1).payload.monsters[0].statusEffects };
}

test('the Thuy imbue slows by a percent value the monster tick understands (25 → 25%)', async (t) => {
  const { statuses } = await imbuedHit(t, { linhCan: 'THUY', skillCode: 'CB_BACH_BO' });
  const slow = statuses.find((effect) => effect.type === 'slow');
  assert.ok(slow && slow.value >= 25, `slow value ${slow?.value}`);
});

test('a weaker same-type imbue never shortens the skill own status (Kim + Phá Giáp Kích keeps 3s)', async (t) => {
  const { before, statuses } = await imbuedHit(t, { linhCan: 'KIM', skillCode: 'CB_PHA_GIAP' });
  const armorBreak = statuses.find((effect) => effect.type === 'armor_break');
  assert.ok(armorBreak.expiresAt - before >= 2900, `armor_break lasts ${armorBreak.expiresAt - before}ms`);
});

test('every buyable, non-retired weapon is equippable by at least one profession', () => {
  const kinds = new Set(Object.values(PROFESSIONS).flatMap((meta) => meta.weaponKinds));
  const orphans = catalog.listItems()
    .filter((item) => item.slot === 'weapon' && !item.retired && Number(item.giaMua) > 0)
    .filter((item) => !kinds.has(item.weaponKind || item.basicAttack?.style))
    .map((item) => item.id);
  assert.deepEqual(orphans, []);
});
