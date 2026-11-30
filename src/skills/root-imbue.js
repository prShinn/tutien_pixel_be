'use strict';

// Ấn hệ linh căn (Mô hình A): kỹ năng thuộc NGHỀ, linh căn chỉ gắn thêm sát thương và/hoặc hiệu ứng lên mục tiêu.
// slow/curse dùng đơn vị % (tick quái đọc value / 100), giống kỹ năng seed.
// Áp cho mọi đòn trúng của kỹ năng nghề có sát thương (không áp cho đòn cơ bản Ngũ Hành ở ô 1).
const ROOT_IMBUES = Object.freeze({
  KIM: { label: 'Phá giáp', effect: 'armor_break', effectVal: 1, duration: 2, mageForm: 'shatter' },
  MOC: { label: 'Trói chân', effect: 'root', effectVal: 1, duration: 1.2, mageForm: 'branch' },
  THUY: { label: 'Làm chậm', effect: 'slow', effectVal: 25, duration: 2, archerForm: 'ice-arrow', mageForm: 'ice-pool' },
  HOA: { label: 'Thiêu đốt', effect: 'burn', effectVal: 4, duration: 3, mageForm: 'fire-lotus' },
  THO: { label: 'Choáng', effect: 'stun', effectVal: 1, duration: 0.7, mageForm: 'quake' },
  QUANG: { label: 'Cường kích', damagePct: 0.15, mageForm: 'sun-column' },
  AM: { label: 'Nguyền rủa', effect: 'curse', effectVal: 15, duration: 3, mageForm: 'void-field' },
  PHONG: { label: 'Tầm xa', damagePct: 0.05, rangeBonus: 1, mageForm: 'wind-wave' },
  LOI: { label: 'Lôi kích', damagePct: 0.05, effect: 'stun', effectVal: 1, duration: 0.55, mageForm: 'lightning-chain' },
});

function rootImbue(linhCan) {
  return ROOT_IMBUES[String(linhCan || '').toUpperCase()] || null;
}

// Kỹ năng nghề có sát thương mới được ấn hệ; đòn cơ bản (COMMON) chỉ tính tương khắc.
function imbueFor(skill, linhCan) {
  if (!skill?.profession || skill.linhCan === 'COMMON' || !(Number(skill.satThuong || 0) > 0)) return null;
  return rootImbue(linhCan);
}

// Hình hiệu ứng theo hệ cho kỹ năng có `vfxByRoot`; nghề không có biến thể thì giữ hình gốc.
function imbuedVfxForm(skill, linhCan) {
  const imbue = skill?.vfxByRoot ? rootImbue(linhCan) : null;
  const form = skill?.profession === 'MAGE' ? imbue?.mageForm : skill?.profession === 'ARCHER' ? imbue?.archerForm : null;
  return form || skill?.vfxForm;
}

function describeImbue(linhCan) {
  const imbue = rootImbue(linhCan);
  if (!imbue) return null;
  return {
    linhCan: String(linhCan).toUpperCase(),
    label: imbue.label,
    damagePct: imbue.damagePct || 0,
    rangeBonus: imbue.rangeBonus || 0,
    ...(imbue.effect ? { effect: imbue.effect, effectVal: imbue.effectVal, duration: imbue.duration } : {}),
  };
}

module.exports = { ROOT_IMBUES, rootImbue, imbueFor, imbuedVfxForm, describeImbue };
