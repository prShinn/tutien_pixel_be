'use strict';

// Hệ số cân bằng theo vai trò. Mặc định nằm ở đây, Admin ghi đè qua admin_content_records (collection `roleBalance`).
// Tra theo thứ tự: default → nghề → nhánh (nhánh sẽ dùng khi có chọn nhánh); trường không khai báo thì kế thừa.
const { DomainError } = require('../domain');

const PROFESSION_IDS = ['MELEE', 'ARCHER', 'MAGE'];
const BRANCH_IDS = ['MELEE_TANK', 'MELEE_DAMAGE', 'ARCHER_DAMAGE', 'ARCHER_CONTROL', 'MAGE_AREA', 'MAGE_SUPPORT'];
const ROLE_IDS = Object.freeze(['default', ...PROFESSION_IDS, ...BRANCH_IDS]);

const LIMITS = Object.freeze({
  reward: { tuVi: [0.5, 1.5], xu: [0.5, 1.5], dropRate: [0.5, 1.5] },
  combat: { pveDamage: [0.25, 2], pvpDamageDealt: [0.25, 2], pvpDamageTaken: [0.25, 2], pvpHeal: [0.25, 2] },
  pvp: { damage: [0.1, 1], heal: [0, 1] },
});

const DEFAULT_RECORD = Object.freeze({
  id: 'default',
  reward: { tuVi: 1, xu: 1, dropRate: 1 },
  combat: { pveDamage: 1, pvpDamageDealt: 1, pvpDamageTaken: 1, pvpHeal: 1 },
  // Sát thương và hồi máu giữa người với người; mục tiêu một trận đấu tay đôi 8–15 giây.
  pvp: { damage: 0.45, heal: 0.6 },
});

const invalid = (message) => new DomainError('INVALID_ROLE_BALANCE', message);
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function parseRoleBalance(input) {
  if (!isPlainObject(input)) throw invalid('Cấu hình vai trò không hợp lệ');
  const id = String(input.id || '');
  if (!ROLE_IDS.includes(id)) throw invalid(`id vai trò phải thuộc: ${ROLE_IDS.join(', ')}`);
  const record = { id };
  for (const [key, value] of Object.entries(input)) {
    if (key === 'id') continue;
    if (!Object.hasOwn(LIMITS, key) || (key === 'pvp' && id !== 'default')) throw invalid(`Trường không được hỗ trợ: ${key}`);
    if (!isPlainObject(value)) throw invalid(`${key} phải là đối tượng`);
    const section = {};
    for (const [field, number] of Object.entries(value)) {
      if (!Object.hasOwn(LIMITS[key], field)) throw invalid(`Trường không được hỗ trợ: ${key}.${field}`);
      const [min, max] = LIMITS[key][field];
      if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max) {
        throw invalid(`${key}.${field} phải là số trong khoảng ${min}–${max}`);
      }
      section[field] = number;
    }
    record[key] = section;
  }
  return record;
}

// Phần thưởng sau hệ số: làm tròn xuống, phần thưởng gốc > 0 thì nhận tối thiểu 1.
function scaleReward(amount, rate) {
  if (!(amount > 0)) return amount;
  return Math.max(1, Math.floor(amount * rate + 1e-9));
}

// Nhãn phần thưởng chứa sẵn con số gốc: đổi theo số thực nhận để thông báo không lệch số dư.
function scaleQuestReward(reward, rate) {
  const amount = scaleReward(reward.amount, rate);
  if (amount === reward.amount || typeof reward.label !== 'string') return { ...reward, amount };
  return { ...reward, amount, label: reward.label.replace(String(reward.amount), String(amount)) };
}

function createRoleBalance() {
  const overrides = new Map();

  function section(key, profession, branch) {
    const merged = { ...DEFAULT_RECORD[key] };
    for (const id of ['default', profession, branch]) Object.assign(merged, overrides.get(id)?.[key]);
    return merged;
  }

  return {
    reward: (profession, branch) => section('reward', profession, branch),
    combat: (profession, branch) => section('combat', profession, branch),
    pvp: () => ({ ...DEFAULT_RECORD.pvp, ...overrides.get('default')?.pvp }),
    records() {
      return ROLE_IDS.map((id) => structuredClone(overrides.get(id) || (id === 'default' ? DEFAULT_RECORD : { id, reward: {}, combat: {} })));
    },
    // Bản ghi sai trong DB không được làm dừng game: bỏ qua, quay về mặc định và ghi log.
    apply(id, { data, deleted } = {}) {
      if (deleted) {
        overrides.delete(id);
        return true;
      }
      try {
        const record = parseRoleBalance(data);
        if (record.id !== id) throw invalid('id không khớp bản ghi');
        overrides.set(id, record);
      } catch (error) {
        overrides.delete(id);
        process.stderr.write(`${JSON.stringify({ level: 'error', event: 'role_balance_record_ignored', id, message: error.message })}\n`);
      }
      return true;
    },
  };
}

module.exports = { ROLE_IDS, DEFAULT_RECORD, parseRoleBalance, scaleReward, scaleQuestReward, createRoleBalance };
