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
    // Chiến Binh có thêm kỹ năng lướt áp sát (CB_LUOT_BO) ở cuối bộ.
    const expectedTiers = profession === 'MELEE' ? [1, 1, 2, 3, 4, 5, 2] : [1, 1, 2, 3, 4, 5];
    assert.equal(skills.length, expectedTiers.length, `${profession} kit size`);
    assert.deepEqual(skills.map((skill) => skill.tier), expectedTiers);
  }
  assert.equal(allSkills.filter((skill) => /^(MELEE|ARCHER|MAGE)_[A-Z]+_\d$/.test(skill.code)).length, 0, 'profession x root matrix is gone');
});

test('PlayerDTO keeps only profession skills in slots, grants the root passive', () => {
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

function skillService({ linhCan = 'LOI', profession = 'MELEE', equipment = {} } = {}) {
  const calls = [];
  const store = { async equipSkills(_userId, _requestId, skillCodes) { calls.push(skillCodes); return { result: { equippedSkills: skillCodes } }; } };
  const players = { snapshot: async () => ({ linhCan, profession, canhGioi: { stt: 9 }, equipment }) };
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

test('hammers, maces, blades, spears and crossbows are retired: not buyable, never dropped, not equippable', async () => {
  const retired = catalog.listItems().filter((item) => item.retired).map((item) => item.id).sort();
  assert.deepEqual(retired, ['AM_WEAPON_AM_DA_DAO', 'THO_WEAPON_DIA_CUI_THUONG', 'WEAPON_BUA_DONG', 'WEAPON_CHUY_SAT', 'WEAPON_DAO_LIEU_DIEP', 'WEAPON_DAO_SAT', 'WEAPON_NO_CO_QUAN', 'WEAPON_THUONG_TRUC']);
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

test('Thiên Lôi Ngự Kiếm Quyết only works for a Lôi warrior holding a sword', async () => {
  const code = 'THIEN_KIEM_NGU_LOI_QUYET';
  const sword = { weapon: { weaponKind: 'sword' } };
  const { service, calls } = skillService({ equipment: sword });
  await service.equip('u1', { requestId: 'sword-equip-01', skillCodes: [code] });
  assert.deepEqual(calls, [[code]]);
  for (const equipment of [{}, { weapon: { weaponKind: 'blade' } }, { weapon: { weaponKind: 'bow' } }]) {
    const other = skillService({ equipment });
    await assert.rejects(other.service.equip('u1', { requestId: 'sword-equip-02', skillCodes: [code] }), { code: 'WEAPON_REQUIRED' });
    await assert.rejects(other.service.learn('u1', { requestId: 'sword-learn-02', skillCode: code }), { code: 'WEAPON_REQUIRED' });
  }
  const archer = skillService({ profession: 'ARCHER', equipment: sword });
  await assert.rejects(archer.service.equip('u1', { requestId: 'sword-equip-03', skillCodes: [code] }), { code: 'SKILL_PROFESSION_MISMATCH' });
  const fire = skillService({ linhCan: 'HOA', equipment: sword });
  await assert.rejects(fire.service.equip('u1', { requestId: 'sword-equip-04', skillCodes: [code] }), { code: 'SKILL_ROOT_MISMATCH' });
});

test('each profession wields exactly one weapon kind: sword, bow, staff', () => {
  assert.deepEqual([...PROFESSIONS.MELEE.weaponKinds], ['sword']);
  assert.deepEqual([...PROFESSIONS.ARCHER.weaponKinds], ['bow']);
  assert.deepEqual([...PROFESSIONS.MAGE.weaponKinds], ['staff']);
});

function loaderFor({ profession, weapon, unequipError }) {
  const calls = [];
  const base = {
    userId: 'u1', name: 'Cu', linhCan: 'KIM', profession, realmCode: 'LUYEN_THE', realmStage: 1, mapCode: 'start',
    learnedSkills: [], equippedSkills: [], equipment: weapon ? { weapon } : {}, stats: { str: 5, agi: 5, vit: 5, ene: 5 },
  };
  const store = {
    playerSnapshot: async () => base,
    async unequipItem(_userId, requestId, slot) {
      calls.push({ requestId, slot });
      if (unequipError) throw unequipError;
      return { player: { ...base, equipment: {} } };
    },
  };
  const world = { getDefault: () => ({ code: 'start' }), getByCode: () => ({ code: 'start' }) };
  return { players: createPlayerService({ store, catalog, world }), calls };
}

test('loading a character sends a weapon its profession can no longer wield back to the bag', async () => {
  for (const [profession, weapon] of [['MELEE', 'WEAPON_DAO_SAT'], ['MELEE', 'WEAPON_THUONG_TRUC'], ['ARCHER', 'WEAPON_NO_CO_QUAN']]) {
    const { players, calls } = loaderFor({ profession, weapon });
    const player = await players.snapshot('u1');
    assert.equal(calls.length, 1, weapon);
    assert.equal(calls[0].slot, 'weapon');
    assert.ok(!player.equipment.weapon, weapon);
  }
  const allowed = loaderFor({ profession: 'MELEE', weapon: 'WEAPON_KIEM_GO' });
  assert.ok((await allowed.players.snapshot('u1')).equipment.weapon);
  assert.equal(allowed.calls.length, 0);
});

test('a full bag keeps the old weapon equipped instead of blocking the character load', async () => {
  const { DomainError } = require('../src/domain');
  const full = loaderFor({ profession: 'MELEE', weapon: 'WEAPON_DAO_SAT', unequipError: new DomainError('INVENTORY_FULL', 'Túi đồ đã đầy', 409) });
  assert.ok((await full.players.snapshot('u1')).equipment.weapon);
  const broken = loaderFor({ profession: 'MELEE', weapon: 'WEAPON_DAO_SAT', unequipError: new Error('db down') });
  await assert.rejects(broken.players.snapshot('u1'), /db down/);
});
