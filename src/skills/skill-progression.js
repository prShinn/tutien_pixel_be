const THIEN_KIEM_NGU_LOI_QUYET = {
  id: 'THIEN_KIEM_NGU_LOI_QUYET',
  code: 'THIEN_KIEM_NGU_LOI_QUYET',
  name: 'Thiên Lôi Ngự Kiếm Quyết',
  icon: '⚡',
  profession: 'MELEE',
  linhCan: 'LOI',
  weaponKinds: ['sword'],
  tier: 2,
  category: 'ACTIVE',
  targetType: 'ENEMY',
  type: 'PHYS',
  scalingStat: 'str',
  satThuong: 2,
  range: 9,
  dienRong: 0,
  mpTieuHao: 20,
  hoiChieu: 16,
  vfxForm: 'sky-bolt',
  moTa: 'Gọi thiên lôi giáng xuống một mục tiêu.',
};

const SKILL_BOOK_CODE = 'SKILL_BOOK';
const SKILL_BOOK_NAME = 'Sách Kỹ Năng';
const SKILL_UPGRADE_CHANCES = Object.freeze({ BOOK: 80, CULTIVATION: 65 });
const cultivationUpgradeCost = (nextLevel) => nextLevel * 100;

const DAMAGE_BONUS_BY_LEVEL = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 1.4];
const MAX_SKILL_LEVEL = DAMAGE_BONUS_BY_LEVEL.length;

function isUpgradeableSkill(skill) {
  return Boolean(skill) && skill.linhCan !== 'COMMON' && String(skill.category || 'ACTIVE').toUpperCase() !== 'PASSIVE';
}

function resolveSkillLevel(skill, skillLevels) {
  if (!isUpgradeableSkill(skill)) return skill;
  const level = skillLevels?.[skill.code] ?? 1;
  const thunderSword = skill.code === THIEN_KIEM_NGU_LOI_QUYET.code;
  const evolved = thunderSword && level === MAX_SKILL_LEVEL;
  const damage = Number(skill.satThuong || 0);
  const cooldown = Number(skill.hoiChieu || 0);
  return {
    ...skill,
    level,
    maxLevel: MAX_SKILL_LEVEL,
    satThuong: thunderSword ? damage + DAMAGE_BONUS_BY_LEVEL[level - 1] : damage * (1 + (level - 1) * 0.08),
    ...(damage === 0 && cooldown > 0 ? { hoiChieu: Number((cooldown * (1 - (level - 1) * 0.04)).toFixed(2)) } : {}),
    ...(thunderSword ? { dienRong: evolved ? 4 : 0 } : {}),
    ...(evolved ? {
      name: 'Thần Lôi Ngự Kiếm Quyết',
      vfxForm: 'lightning-rain',
      moTa: 'Gọi thiên lôi giáng xuống mục tiêu và các kẻ địch xung quanh.',
    } : {}),
  };
}

module.exports = { THIEN_KIEM_NGU_LOI_QUYET, SKILL_BOOK_CODE, SKILL_BOOK_NAME, MAX_SKILL_LEVEL, SKILL_UPGRADE_CHANCES, cultivationUpgradeCost, isUpgradeableSkill, resolveSkillLevel };
