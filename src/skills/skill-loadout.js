'use strict';

// Bộ kỹ năng của người chơi:
// - Ô 1: kỹ năng common do hệ thống tự gán theo loại vũ khí đang cầm (người chơi không học/không chọn).
//   Sát thương của nó vẫn tính tương khắc theo linh căn người chơi (damageFor dùng session.linhCan).
// - Ô 2..5: tối đa 4 kỹ năng chủ động, người chơi tự chọn.
// Nhân vật có nghề (Mô hình A): ô 1 = NGU_HANH_<nghề>, ô 2..5 = kỹ năng của nghề (linhCan 'ANY'), linh căn chỉ ấn hệ.
// Nhân vật cũ chưa chọn nghề (profession NULL) giữ luật cũ: ô 1 theo vũ khí, ô 2..5 theo linh căn.

const AUTO_COMMON_BY_WEAPON = Object.freeze({
  bow: 'CUNG_LIEN_CHAU',
  blade: 'DAO_LIET_NGUYET',
  spear: 'THUONG_BACH_BO',
  hammer: 'BUA_SON_TACH',
  mace: 'CHUY_THIET_COT',
  crossbow: 'NO_PHA_GIAP',
});
const DEFAULT_AUTO_COMMON = 'NGU_HANH_KICH';
const MAX_ROOT_SKILL_SLOTS = 4;

function weaponKindOf(equipment) {
  const weapon = equipment?.weapon;
  return String(weapon?.weaponKind || weapon?.basicAttack?.style || '').trim().toLowerCase();
}

function isActive(skill) {
  return String(skill?.category || 'ACTIVE').toUpperCase() !== 'PASSIVE';
}

// Mã kỹ năng tự gán cho ô 1; null nếu catalog không còn kỹ năng phù hợp.
function autoCommonSkillCode(equipment, skills, profession) {
  if (profession) return skills.find((skill) => skill.code === 'NGU_HANH_' + profession && skill.profession === profession && skill.linhCan === 'COMMON')?.code || null;
  const exists = (code) => skills.some((skill) => skill.code === code && skill.linhCan === 'COMMON');
  const preferred = AUTO_COMMON_BY_WEAPON[weaponKindOf(equipment)];
  if (preferred && exists(preferred)) return preferred;
  return exists(DEFAULT_AUTO_COMMON) ? DEFAULT_AUTO_COMMON : null;
}

// Kỹ năng nghề có `weaponKinds` (vd Thiên Lôi Ngự Kiếm Quyết: chiến binh cầm kiếm) chỉ lĩnh hội/trang bị khi đang cầm đúng loại vũ khí.
function weaponAllows(skill, equipment) {
  if (!skill?.profession || !Array.isArray(skill.weaponKinds) || !skill.weaponKinds.length) return true;
  return skill.weaponKinds.includes(weaponKindOf(equipment));
}

// Kỹ năng nghề mang `linhCan: 'ANY'`: dùng được với mọi linh căn (linh căn chỉ ấn hệ lên kỹ năng).
function matchesRoot(skill, linhCan) {
  return Boolean(skill) && (skill.linhCan === linhCan || (Boolean(skill.profession) && skill.linhCan === 'ANY'));
}

// Nội tại của linh căn: tự cấp theo linh căn (mọi nghề), không cần lĩnh hội.
function rootPassiveCodes(skills, linhCan) {
  return (skills || []).filter((skill) => !isActive(skill) && skill.linhCan === linhCan).map((skill) => skill.code);
}

// Bộ khởi đầu của nghề: kỹ năng nghề tier 1 (lĩnh hội + gán sẵn) và nội tại linh căn.
function starterLoadout(skills, profession, linhCan) {
  const starters = (skills || []).filter((skill) => skill.profession === profession && skill.linhCan === 'ANY'
    && isActive(skill) && Math.max(1, Number(skill.tier || 1)) === 1);
  const equippedSkills = starters.slice(0, MAX_ROOT_SKILL_SLOTS).map((skill) => skill.code);
  return { learnedSkills: [...equippedSkills, ...rootPassiveCodes(skills, linhCan)], equippedSkills };
}

// Kỹ năng người chơi được tự chọn vào ô 2..5: chủ động và khớp linh căn (hoặc kỹ năng nghề dùng chung).
function isSelectableRootSkill(skill, linhCan) {
  return matchesRoot(skill, linhCan) && isActive(skill);
}

// Lọc loadout đã lưu về đúng luật mới (dữ liệu cũ có thể còn kỹ năng common hoặc khác linh căn).
function rootLoadout(equippedCodes, skills, linhCan, profession) {
  const seen = new Set();
  const result = [];
  for (const code of equippedCodes || []) {
    if (seen.has(code)) continue;
    const skill = skills.find((entry) => entry.code === code);
    if (!isSelectableRootSkill(skill, linhCan) || (skill.profession && skill.profession !== profession) || (profession && !skill.profession)) continue;
    seen.add(code);
    result.push(code);
    if (result.length >= MAX_ROOT_SKILL_SLOTS) break;
  }
  return result;
}

module.exports = {
  AUTO_COMMON_BY_WEAPON,
  DEFAULT_AUTO_COMMON,
  MAX_ROOT_SKILL_SLOTS,
  weaponKindOf,
  autoCommonSkillCode,
  matchesRoot,
  weaponAllows,
  rootPassiveCodes,
  starterLoadout,
  isSelectableRootSkill,
  rootLoadout,
};
