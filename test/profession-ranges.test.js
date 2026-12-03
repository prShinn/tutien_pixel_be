'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProfessionSkills } = require('../src/data/profession-skills');
const { PROFESSION_RANGE, basicAttackRange, skillRange } = require('../src/realtime/gameplay-service');

const skills = createProfessionSkills();
const rangeOf = (code) => {
  const skill = skills.find((entry) => entry.code === code);
  return skillRange({ profession: skill.profession }, skill);
};

test('mages outrange archers, archers outrange warriors, for basic and skill attacks', () => {
  const basic = (profession) => basicAttackRange({ profession });
  assert.ok(basic('MAGE') > basic('ARCHER') && basic('ARCHER') > basic('MELEE'));
  for (const edge of ['min', 'max']) {
    assert.ok(PROFESSION_RANGE.MAGE.skill[edge] > PROFESSION_RANGE.ARCHER.skill[edge]);
    assert.ok(PROFESSION_RANGE.ARCHER.skill[edge] > PROFESSION_RANGE.MELEE.skill[edge]);
  }
});

test('the Phong secret skill reaches farther than the other elements of the same profession', () => {
  for (const prefix of ['CB', 'CT', 'PS']) {
    assert.ok(rangeOf(prefix + '_BT_PHONG') > rangeOf(prefix + '_BT_HOA'), prefix);
  }
});
