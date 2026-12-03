'use strict';

// Điều kiện nhận nhiệm vụ và phí phải nộp lúc nhận. Linh thạch là vật phẩm (không phải tiền trong ví).
const { DomainError } = require('../domain');

const MAX_COST_ITEMS = 5;
const MAX_COST_QUANTITY = 99;

const invalid = (message) => new DomainError('INVALID_QUEST_REQUIREMENT', message, 400);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const findItem = (items, code) => items.find((item) => item.id === code || item.maDo === code);
const format = (value) => Number(value || 0).toLocaleString('vi-VN');

// Trả về undefined khi không có điều kiện nào, để bản ghi không mang đối tượng rỗng.
function parseRequirements(input, items) {
  if (input == null) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) throw invalid('Điều kiện nhận nhiệm vụ không hợp lệ');
  const unknown = Object.keys(input).find((key) => !['minRealm', 'minCombatPower', 'xu', 'items'].includes(key));
  if (unknown) throw invalid(`Điều kiện không được hỗ trợ: ${unknown}`);
  const result = {};
  const number = (key, max, message) => {
    if (input[key] == null || input[key] === 0) return;
    if (!integer(input[key], 1, max)) throw invalid(message);
    result[key] = input[key];
  };
  number('minRealm', 13, 'Cảnh giới yêu cầu phải từ bậc 1 đến 13');
  number('minCombatPower', 1_000_000_000, 'Lực chiến yêu cầu không hợp lệ');
  number('xu', 1_000_000_000, 'Phí xu không hợp lệ');
  if (input.items != null) {
    if (!Array.isArray(input.items) || input.items.length > MAX_COST_ITEMS) throw invalid(`Phí vật phẩm tối đa ${MAX_COST_ITEMS} dòng`);
    const seen = new Set();
    const costs = input.items.map((entry) => {
      const item = entry && typeof entry.itemId === 'string' ? findItem(items, entry.itemId) : null;
      if (!item) throw invalid('Vật phẩm phải nộp không có trong danh mục');
      if (String(item.type || item.loai).toUpperCase() === 'EQUIPMENT') throw invalid('Chỉ thu phí bằng vật phẩm xếp chồng');
      if (seen.has(item.id)) throw invalid('Mỗi vật phẩm phí chỉ khai báo một dòng');
      seen.add(item.id);
      if (!integer(entry.amount, 1, MAX_COST_QUANTITY)) throw invalid(`Số lượng vật phẩm phí phải từ 1 đến ${MAX_COST_QUANTITY}`);
      return { itemId: item.id, amount: entry.amount, name: String(item.name || item.tenDo || item.id) };
    });
    if (costs.length) result.items = costs;
  }
  return Object.keys(result).length ? result : undefined;
}

// context: { realmRank, realmName(stt), combatPower, xu, itemCounts: Map<itemId, số lượng> }
function checkRequirements(requirements, context = {}) {
  if (!requirements) return [];
  const checks = [];
  if (requirements.minRealm) {
    const name = context.realmName?.(requirements.minRealm) || `bậc ${requirements.minRealm}`;
    checks.push({ type: 'realm', label: `Cảnh giới từ ${name}`, met: Number(context.realmRank || 0) >= requirements.minRealm });
  }
  if (requirements.minCombatPower) {
    const current = Number(context.combatPower || 0);
    checks.push({ type: 'combatPower', label: `Lực chiến từ ${format(requirements.minCombatPower)} (hiện ${format(current)})`, met: current >= requirements.minCombatPower });
  }
  if (requirements.xu) {
    checks.push({ type: 'xu', label: `Phí ${format(requirements.xu)} Xu`, met: Number(context.xu || 0) >= requirements.xu });
  }
  for (const cost of requirements.items || []) {
    const owned = Number(context.itemCounts?.get(cost.itemId) || 0);
    checks.push({ type: 'item', label: `Phí ${cost.amount} ${cost.name || cost.itemId} (có ${format(owned)})`, met: owned >= cost.amount });
  }
  return checks;
}

module.exports = { parseRequirements, checkRequirements };
