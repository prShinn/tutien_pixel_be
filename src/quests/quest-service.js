const { DomainError } = require('../domain');
const { validateRequestId } = require('../inventory/inventory-service');
const { QUEST_DEFINITIONS } = require('./quest-catalog');
const { parseRequirements } = require('./quest-requirements');

const QUEST_ID = /^[a-z0-9_-]{1,64}$/;
const EVENT_TYPES = new Set(['monster_kill', 'collect_item', 'map_enter', 'reach_realm']);
const QUEST_CATEGORIES = new Set(['main', 'side', 'daily']);

function applyChain(quest) {
  if (quest.chainId == null || quest.chainId === '') {
    delete quest.chainId;
    delete quest.chainName;
    delete quest.chainStep;
    return;
  }
  const name = String(quest.chainName || '').trim();
  if (typeof quest.chainId !== 'string' || !QUEST_ID.test(quest.chainId) || !name || name.length > 80
      || !Number.isSafeInteger(quest.chainStep) || quest.chainStep < 1 || quest.chainStep > 999) {
    throw new DomainError('INVALID_QUEST_CHAIN', 'Chuỗi nhiệm vụ cần mã, tên (tối đa 80 ký tự) và số bước từ 1 đến 999', 400);
  }
  quest.chainName = name;
}

// Kiểm quan hệ giữa các nhiệm vụ trước khi Admin lưu: cấu hình sai ở đây sẽ khóa người chơi vĩnh viễn.
function assertQuestGraph(quest, definitions) {
  const byId = new Map(definitions.map((entry) => [entry.id, entry]));
  byId.set(quest.id, quest);
  if (quest.requiresQuestId) {
    const parent = byId.get(quest.requiresQuestId);
    if (!parent) throw new DomainError('INVALID_QUEST_PREREQUISITE', 'Nhiệm vụ tiên quyết không tồn tại', 400);
    if (parent.hidden && !quest.hidden) throw new DomainError('INVALID_QUEST_PREREQUISITE', 'Nhiệm vụ tiên quyết đang bị ẩn', 400);
    const visited = new Set([quest.id]);
    for (let current = parent; current; current = byId.get(current.requiresQuestId)) {
      if (visited.has(current.id)) throw new DomainError('INVALID_QUEST_PREREQUISITE', 'Chuỗi nhiệm vụ bị vòng lặp', 400);
      visited.add(current.id);
    }
  }
  if (quest.hidden) {
    const child = [...byId.values()].find((entry) => entry.requiresQuestId === quest.id && !entry.hidden);
    if (child) throw new DomainError('QUEST_IN_USE', `Không thể ẩn: nhiệm vụ “${child.title || child.id}” đang phụ thuộc`, 409);
  }
  if (quest.chainId) {
    const clash = [...byId.values()].find((entry) => entry.id !== quest.id && !entry.hidden && !quest.hidden
      && entry.chainId === quest.chainId && entry.chainStep === quest.chainStep);
    if (clash) throw new DomainError('INVALID_QUEST_CHAIN', `Bước ${quest.chainStep} của chuỗi đã thuộc nhiệm vụ “${clash.title || clash.id}”`, 409);
  }
}

function validateQuestDefinition(input, items, worlds = [], monsters = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DomainError('INVALID_QUEST', 'Dữ liệu nhiệm vụ không hợp lệ', 400);
  const quest = structuredClone(input);
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
  if (typeof quest.id !== 'string' || !QUEST_ID.test(quest.id) || !QUEST_CATEGORIES.has(quest.category)
      || !String(quest.title || '').trim() || quest.title.length > 100
      || !String(quest.giver || '').trim() || quest.giver.length > 80
      || !String(quest.location || '').trim() || quest.location.length > 100
      || !String(quest.summary || '').trim() || quest.summary.length > 300
      || !String(quest.objective || '').trim() || quest.objective.length > 160
      || !integer(quest.target, 0, 1000000)
      || !integer(quest.initialProgress, 0, quest.target)
      || !['active', 'available'].includes(quest.initialStatus)
      || !EVENT_TYPES.has(quest.eventType)
      || !Array.isArray(quest.rewards) || quest.rewards.length > 8) {
    throw new DomainError('INVALID_QUEST', 'Thông tin nhiệm vụ không hợp lệ', 400);
  }
  if (quest.requiresQuestId != null
      && (typeof quest.requiresQuestId !== 'string' || !QUEST_ID.test(quest.requiresQuestId) || quest.requiresQuestId === quest.id)) {
    throw new DomainError('INVALID_QUEST_PREREQUISITE', 'Điều kiện tiên quyết không hợp lệ', 400);
  }
  if (quest.requiresQuestId) quest.initialStatus = 'available';
  else delete quest.requiresQuestId;
  applyChain(quest);
  const requirements = parseRequirements(quest.requirements, items);
  if (requirements) {
    // Có điều kiện hoặc phí thì người chơi phải tự bấm nhận, không được kích hoạt sẵn.
    quest.requirements = requirements;
    quest.initialStatus = 'available';
    quest.initialProgress = 0;
  } else {
    delete quest.requirements;
  }
  if (quest.hidden != null && typeof quest.hidden !== 'boolean') throw new DomainError('INVALID_QUEST', 'Tùy chọn ẩn nhiệm vụ không hợp lệ', 400);
  if (!quest.hidden) delete quest.hidden;
  if (quest.turnInItems != null && typeof quest.turnInItems !== 'boolean') {
    throw new DomainError('INVALID_QUEST', 'Tùy chọn giao vật phẩm không hợp lệ', 400);
  }
  if (quest.turnInItems && (quest.eventType !== 'collect_item' || quest.target < 1)) {
    throw new DomainError('INVALID_QUEST', 'Giao vật phẩm yêu cầu nhiệm vụ thu thập với số lượng dương', 400);
  }
  if (quest.eventType === 'reach_realm') {
    if (!integer(quest.target, 1, 13) || quest.initialProgress !== 0) {
      throw new DomainError('INVALID_QUEST', 'Bậc cảnh giới phải từ 1 đến 13 và tiến độ ban đầu phải bằng 0', 400);
    }
    delete quest.targetMapCode;
    delete quest.targetItemId;
    delete quest.targetMonsterId;
  }
  if (quest.targetMapCode != null
      && (typeof quest.targetMapCode !== 'string' || !worlds.some((entry) => entry.code === quest.targetMapCode))) {
    throw new DomainError('INVALID_QUEST_TARGET_MAP', 'Bản đồ mục tiêu không có trong danh mục', 400);
  }
  if (quest.eventType === 'map_enter') {
    if (typeof quest.targetMapCode !== 'string' || !worlds.some((entry) => entry.code === quest.targetMapCode)) {
      throw new DomainError('INVALID_QUEST_TARGET_MAP', 'Bản đồ mục tiêu không có trong danh mục', 400);
    }
    delete quest.targetItemId;
    delete quest.targetMonsterId;
  } else if (quest.eventType === 'monster_kill') {
    if (quest.targetMonsterId != null
        && (typeof quest.targetMonsterId !== 'string' || !monsters.some((monster) => monster.id === quest.targetMonsterId || monster.code === quest.targetMonsterId))) {
      throw new DomainError('INVALID_QUEST_TARGET_MONSTER', 'Quái vật mục tiêu không có trong danh mục', 400);
    }
    delete quest.targetItemId;
  } else if (quest.eventType === 'collect_item') {
    if (typeof quest.targetItemId !== 'string' || !items.some((item) => item.id === quest.targetItemId || item.maDo === quest.targetItemId)) {
      throw new DomainError('INVALID_QUEST_TARGET_ITEM', 'Vật phẩm mục tiêu không có trong danh mục', 400);
    }
    delete quest.targetMonsterId;
    if (quest.turnInItems) {
      const item = items.find((entry) => entry.id === quest.targetItemId || entry.maDo === quest.targetItemId);
      if (String(item.type || item.loai).toUpperCase() === 'EQUIPMENT') {
        throw new DomainError('INVALID_QUEST_TARGET_ITEM', 'Chỉ có thể giao vật phẩm xếp chồng', 400);
      }
      quest.targetItemId = item.id;
    }
  }
  for (const reward of quest.rewards) {
    if (!reward || !['xu', 'tuVi', 'item'].includes(reward.type)
        || !integer(reward.amount, 1, reward.type === 'item' ? 99 : 1000000000)
        || !String(reward.label || '').trim() || reward.label.length > 80) {
      throw new DomainError('INVALID_QUEST_REWARD', 'Phần thưởng nhiệm vụ không hợp lệ', 400);
    }
    if (reward.type === 'item' && (typeof reward.itemId !== 'string'
        || !items.some((item) => item.id === reward.itemId || item.maDo === reward.itemId))) {
      throw new DomainError('INVALID_QUEST_REWARD_ITEM', 'Vật phẩm phần thưởng không có trong danh mục', 400);
    }
  }
  return quest;
}

function createQuestService({ store, catalog, world, players, initialOverrides = [] }) {
  let definitions = QUEST_DEFINITIONS.map((quest) => structuredClone(quest));

  function applyOverrides(records) {
    const next = new Map(QUEST_DEFINITIONS.map((quest) => [quest.id, structuredClone(quest)]));
    for (const override of records || []) {
      if (!override || override.deleted) continue;
      try {
        const quest = validateQuestDefinition(override.data, catalog.listItems(), world?.listSummaries?.() || [], catalog.listMonsters());
        if (quest.id === override.id) next.set(quest.id, quest);
      } catch (error) {
        process.stderr.write(`${JSON.stringify({ level: 'error', event: 'quest_override_ignored', id: override.id, message: error.message })}\n`);
      }
    }
    definitions = [...next.values()];
    return list();
  }

  function list() {
    return definitions.map((quest) => structuredClone(quest));
  }

  applyOverrides(initialOverrides);

  // Lực chiến tính bằng đúng công thức hiển thị cho người chơi.
  const combatPowerOf = players ? (player) => players.decorate(player).combatPower : null;

  async function snapshot(userId) {
    return store.questSnapshot(userId, definitions, combatPowerOf);
  }

  async function mutate(userId, requestId, questId, action) {
    validateRequestId(requestId);
    if (!['accept', 'track', 'claim'].includes(action)) throw new DomainError('INVALID_QUEST_ACTION', 'Thao tác nhiệm vụ không hợp lệ');
    const result = await store.questAction(userId, requestId, String(questId || ''), action, definitions, catalog.listItems(), catalog.roleBalance?.reward, combatPowerOf);
    return result.result;
  }

  async function applyEvent(userId, eventId, event) {
    validateRequestId(eventId);
    return (await store.applyQuestEvent(userId, eventId, event, definitions, combatPowerOf)).result;
  }

  return { snapshot, mutate, applyEvent, list, applyOverrides };
}

module.exports = { createQuestService, validateQuestDefinition, assertQuestGraph };
