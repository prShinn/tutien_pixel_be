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

// Hồi chiêu gốc của mọi kỹ năng chủ động được nhân hệ số này; nâng tầng sẽ giảm dần.
const COOLDOWN_SCALE = 1.5;
const COOLDOWN_REDUCTION_PER_LEVEL = 0.04;

function scaledCooldown(cooldown, level = 1) {
  return Number((cooldown * COOLDOWN_SCALE * (1 - (level - 1) * COOLDOWN_REDUCTION_PER_LEVEL)).toFixed(2));
}

function resolveSkillLevel(skill, skillLevels) {
  if (!isUpgradeableSkill(skill)) {
    const base = Number(skill?.hoiChieu || 0);
    return base > 0 && String(skill.category || 'ACTIVE').toUpperCase() !== 'PASSIVE'
      ? { ...skill, hoiChieu: scaledCooldown(base) }
      : skill;
  }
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
    ...(cooldown > 0 ? { hoiChieu: scaledCooldown(cooldown, level) } : {}),
    ...(thunderSword ? { dienRong: evolved ? 4 : 0 } : {}),
    ...(evolved ? {
      name: 'Thần Lôi Ngự Kiếm Quyết',
      vfxForm: 'lightning-rain',
      moTa: 'Gọi thiên lôi giáng xuống mục tiêu và các kẻ địch xung quanh.',
    } : {}),
  };
}

module.exports = { THIEN_KIEM_NGU_LOI_QUYET, SKILL_BOOK_CODE, SKILL_BOOK_NAME, MAX_SKILL_LEVEL, SKILL_UPGRADE_CHANCES, cultivationUpgradeCost, isUpgradeableSkill, resolveSkillLevel };
