'use strict';

// Chính sách cửa hàng:
// - Hạ Phẩm Linh Thạch không bán trong shop (chỉ rơi từ quái/boss).
// - Vũ khí bán ở shop chỉ là vũ khí cơ bản (cảnh giới 1, không thuộc linh căn, tổng công kích <= 12).
//   Vũ khí xịn không bán nữa (giaBan giữ nguyên để bán lại) và được thêm vào bảng rơi của boss.
const BASIC_WEAPON_MAX_ATTACK = 12;

const isAdvancedWeapon = (item) => item?.slot === 'weapon'
  && (Boolean(item.linhCan) || Number(item.requiredRealmStt || 1) > 1
    || Number(item.stats?.pAtk || 0) + Number(item.stats?.mAtk || 0) > BASIC_WEAPON_MAX_ATTACK);

// bossTables: { tier1: mảng rơi của boss tân thủ, tier2: mảng rơi của boss Huyết Nguyệt }
function applyShopPolicy(items, bossTables) {
  for (const item of items) {
    if (item.id === 'STONE_LINH_NHO') item.giaMua = 0;
    if (isAdvancedWeapon(item)) item.giaMua = 0;
  }
  for (const item of items) {
    if (!isAdvancedWeapon(item) || Number(item.giaBan || 0) <= 0 || item.retired) continue;
    const tier = Number(item.requiredRealmStt || 1);
    const table = tier >= 2 ? bossTables.tier2 : bossTables.tier1;
    if (Array.isArray(table) && !table.some((entry) => entry.itemId === item.id)) {
      table.push({ itemId: item.id, chance: tier >= 2 ? 0.04 : 0.03, min: 1, max: 1 });
    }
  }
}

module.exports = { applyShopPolicy, isAdvancedWeapon, BASIC_WEAPON_MAX_ATTACK };
