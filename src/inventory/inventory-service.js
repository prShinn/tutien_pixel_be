const { DomainError } = require('../domain');
const { BALANCE } = require('../data/balance');

function validateRequestId(requestId) {
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(requestId)) {
    throw new DomainError('INVALID_REQUEST_ID', 'requestId phải dài 8-80 ký tự');
  }
}

function createInventoryService({ store, catalog, players }) {
  function findItem(itemCode) {
    if (typeof itemCode !== 'string' || !itemCode.trim()) throw new DomainError('ITEM_NOT_FOUND', 'Vật phẩm không tồn tại', 404);
    const item = catalog.getItemByCode(itemCode.trim());
    if (!item) throw new DomainError('ITEM_NOT_FOUND', 'Vật phẩm không tồn tại', 404);
    return item;
  }

  function effectFor(item, mode) {
    const type = String(item.type || item.loai || '').toUpperCase();
    if (type === 'STONE' || type === 'ELEMSTONE') {
      const amount = Math.floor(Number(item.giaTriTuVi || 0));
      if (!Number.isSafeInteger(amount) || amount <= 0) throw new DomainError('INVALID_ITEM_EFFECT', 'Giá trị vật phẩm tu vi không hợp lệ', 409);
      return { kind: 'cultivation', amount };
    }
    if (mode === 'ABSORB') throw new DomainError('ITEM_NOT_ABSORBABLE', 'Chỉ có thể hấp thụ vật phẩm tu vi', 400);
    if (type === 'BREAKTHROUGH_PILL') throw new DomainError('BREAKTHROUGH_PILL_RESERVED', 'Giữ đan trong túi; đan tự tiêu hao khi phá đại cảnh giới thành công', 409);
    if (type === 'LINDAN') {
      const amount = Math.floor(Number(item.tuViLinhCanVal || 0));
      if (!Number.isSafeInteger(amount) || amount <= 0) throw new DomainError('INVALID_ITEM_EFFECT', 'Giá trị vật phẩm linh căn không hợp lệ', 409);
      return { kind: 'root_cultivation', amount, cap: BALANCE.progression.linhCan.itemCap };
    }
    if (type === 'BAG_EXPAND') {
      const slots = Math.floor(Number(item.bagSlots || 0));
      if (!Number.isSafeInteger(slots) || slots < 1 || slots > 40) {
        throw new DomainError('INVALID_ITEM_EFFECT', 'Giá trị mở rộng túi đồ không hợp lệ', 409);
      }
      return { kind: 'bag_expand', slots };
    }
    if (type === 'STAT_RESET') {
      return { kind: 'stat_reset' };
    }
    if (type === 'EXCHANGE_XU') {
      const xuAmount = Math.floor(Number(item.xuAmount || 0));
      if (!Number.isSafeInteger(xuAmount) || xuAmount <= 0 || xuAmount > 1_000_000) {
        throw new DomainError('INVALID_ITEM_EFFECT', 'Giá trị quy đổi Xu không hợp lệ', 409);
      }
      return { kind: 'exchange_xu', xuAmount };
    }
    if (type === 'POTION' || type === 'CONSUME') {
      const healHp = Math.floor(Number(item.healHp || 0));
      const healMp = Math.floor(Number(item.healMp || 0));
      const statBoost = Math.floor(Number(item.statBoost || 0));
      const statKey = String(item.statKey || 'str').toLowerCase();
      // Bình hồi dần: regenHpPerSec HP mỗi giây trong regenDurationSec giây (buff chạy ở realtime).
      const regenHpPerSec = Math.floor(Number(item.regenHpPerSec || 0));
      const regenDurationSec = regenHpPerSec > 0 ? Math.floor(Number(item.regenDurationSec || 10)) : 0;
      if (![regenHpPerSec, regenDurationSec].every(Number.isSafeInteger) || regenHpPerSec < 0 || regenDurationSec < 0 || regenDurationSec > 120) {
        throw new DomainError('INVALID_ITEM_EFFECT', 'Hiệu ứng hồi dần không hợp lệ', 409);
      }
      if (![healHp, healMp, statBoost].every(Number.isSafeInteger) || healHp < 0 || healMp < 0 || statBoost < 0
          || (statBoost > 0 && !['str', 'agi', 'vit', 'ene'].includes(statKey))) {
        throw new DomainError('INVALID_ITEM_EFFECT', 'Hiệu ứng vật phẩm không hợp lệ', 409);
      }
      if (healHp + healMp + statBoost + regenHpPerSec === 0) throw new DomainError('ITEM_USE_NOT_SUPPORTED', 'Vật phẩm này chưa có hiệu ứng sử dụng', 409);
      return { kind: 'potion', healHp, healMp, statBoost, statKey, regenHpPerSec, regenDurationSec };
    }
    throw new DomainError('ITEM_USE_NOT_SUPPORTED', 'Vật phẩm này chưa hỗ trợ sử dụng', 409);
  }

  async function mutate(userId, requestId, itemCode, operation, mode, quantity = 1) {
    validateRequestId(requestId);
    const count = quantity == null ? 1 : Number(quantity);
    if (!Number.isSafeInteger(count) || count < 1 || count > 99) throw new DomainError('INVALID_QUANTITY', 'Số lượng phải từ 1 đến 99');
    const item = findItem(itemCode);
    const effect = effectFor(item, mode);
    if (count > 1 && effect.kind !== 'cultivation') throw new DomainError('INVALID_QUANTITY', 'Vật phẩm này chỉ dùng từng cái một');
    const mutation = await store.useInventoryItem(userId, requestId, item.id, operation, effect, count, catalog.roleBalance?.reward);
    return { player: players.decorate(mutation.player), result: mutation.result };
  }

  function use(userId, requestId, itemCode) {
    return mutate(userId, requestId, itemCode, 'ITEM_USE', 'USE');
  }

  function absorb(userId, requestId, itemCode, quantity = 1) {
    return mutate(userId, requestId, itemCode, 'CULTIVATION_ABSORB', 'ABSORB', quantity);
  }

  async function sort(userId) {
    const player = await store.sortInventory(userId);
    return { player: players.decorate(player), result: { type: 'sorted', moved: Number(player?._moved || 0) } };
  }

  return { use, absorb, sort };
}

module.exports = { createInventoryService, validateRequestId };
