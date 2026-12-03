const { DomainError } = require('../domain');
const { validateRequestId } = require('../inventory/inventory-service');
const { QUEST_DEFINITIONS } = require('./quest-catalog');
const { parseRequirements } = require('./quest-requirements');
const { npcDirectory, bindNpcs } = require('./quest-npcs');
const { bindAreas } = require('./quest-areas');

const QUEST_ID = /^[a-z0-9_-]{1,64}$/;
const EVENT_TYPES = new Set(['monster_kill', 'collect_item', 'map_enter', 'reach_realm']);
const QUEST_CATEGORIES = new Set(['main', 'side', 'daily', 'secret']);
const NPC_ID = /^[A-Za-z0-9_-]{1,80}$/;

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

// npcs = null khi nạp bản ghi đã lưu: NPC biến mất không được làm mất cả nhiệm vụ.
function applyNpcs(quest, npcs) {
  for (const key of ['giverNpcId', 'turnInNpcId']) {
    if (quest[key] == null || quest[key] === '') { delete quest[key]; continue; }
    if (typeof quest[key] !== 'string' || !NPC_ID.test(quest[key]) || (npcs && !npcs.has(quest[key]))) {
      throw new DomainError('INVALID_QUEST_NPC', 'NPC giao hoặc trả nhiệm vụ không có trên bản đồ đã publish', 400);
    }
  }
  if (quest.turnInNpcId && !quest.giverNpcId) throw new DomainError('INVALID_QUEST_NPC', 'Có NPC trả thì phải chọn NPC giao', 400);
  const giver = npcs?.get(quest.giverNpcId);
  if (giver) {
    quest.giver = giver.name;
    if (!String(quest.location || '').trim()) quest.location = giver.mapName;
  }
}

const mapNameOf = (worlds, code) => {
  const entry = worlds.find((world) => world.code === code);
  return entry ? String(entry.tenMap || entry.code) : '';
};

// getWorld = null khi nạp bản ghi đã lưu: bãi quái bị xóa sau đó thì điểm đến lùi về cả bản đồ.
// Nhãn khu vực luôn lấy tên bản đồ trong dữ liệu, chỉ nhiệm vụ cũ mới còn chữ nhập tay.
function applyArea(quest, worlds, getWorld) {
  if (quest.area == null || quest.eventType === 'reach_realm' || quest.eventType === 'map_enter' || !quest.area.mapCode) {
    delete quest.area;
    const target = quest.eventType === 'reach_realm' ? '' : mapNameOf(worlds, quest.targetMapCode);
    if (!String(quest.location || '').trim() && target) quest.location = target;
    return;
  }
  const { mapCode, packId = null } = quest.area;
  const invalid = (message) => new DomainError('INVALID_QUEST_AREA', message, 400);
  if (typeof mapCode !== 'string' || (getWorld && !worlds.some((world) => world.code === mapCode))) {
    throw invalid('Bản đồ làm nhiệm vụ không có trong danh mục');
  }
  if (packId != null && packId !== '' && (typeof packId !== 'string' || packId.length > 80
      || (getWorld && !(getWorld(mapCode)?.monsterSpawns || []).some((pack) => pack.packId === packId)))) {
    throw invalid('Bãi quái không có trên bản đồ đã chọn');
  }
  if (quest.targetMapCode && quest.targetMapCode !== mapCode) throw invalid('Khu vực làm nhiệm vụ phải trùng bản đồ giới hạn tiến độ');
  quest.area = packId ? { mapCode, packId } : { mapCode };
  quest.location = mapNameOf(worlds, mapCode) || quest.location;
}

// Kiểm quan hệ giữa các nhiệm vụ trước khi Admin lưu: cấu hình sai ở đây sẽ khóa người chơi vĩnh viễn.
function assertQuestGraph(quest, definitions) {
  const byId = new Map(definitions.map((entry) => [entry.id, entry]));
  byId.set(quest.id, quest);
  if (quest.requiresQuestId) {
    const parent = byId.get(quest.requiresQuestId);
    if (!parent) throw new DomainError('INVALID_QUEST_PREREQUISITE', 'Nhiệm vụ tiên quyết không tồn tại', 400);
    if (parent.hidden && !quest.hidden) throw new DomainError('INVALID_QUEST_PREREQUISITE', 'Nhiệm vụ tiên quyết đang bị tạm tắt', 400);
    const visited = new Set([quest.id]);
    for (let current = parent; current; current = byId.get(current.requiresQuestId)) {
      if (visited.has(current.id)) throw new DomainError('INVALID_QUEST_PREREQUISITE', 'Chuỗi nhiệm vụ bị vòng lặp', 400);
      visited.add(current.id);
    }
  }
  if (quest.hidden) {
    const child = [...byId.values()].find((entry) => entry.requiresQuestId === quest.id && !entry.hidden);
    if (child) throw new DomainError('QUEST_IN_USE', `Không thể tạm tắt: nhiệm vụ “${child.title || child.id}” đang phụ thuộc`, 409);
  }
  if (quest.chainId) {
    const clash = [...byId.values()].find((entry) => entry.id !== quest.id && !entry.hidden && !quest.hidden
      && entry.chainId === quest.chainId && entry.chainStep === quest.chainStep);
    if (clash) throw new DomainError('INVALID_QUEST_CHAIN', `Bước ${quest.chainStep} của chuỗi đã thuộc nhiệm vụ “${clash.title || clash.id}”`, 409);
  }
}

function validateQuestDefinition(input, items, worlds = [], monsters = [], npcs = null, getWorld = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DomainError('INVALID_QUEST', 'Dữ liệu nhiệm vụ không hợp lệ', 400);
  const quest = structuredClone(input);
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
  applyArea(quest, worlds, getWorld);
  applyNpcs(quest, npcs);
  if (!String(quest.location || '').trim()) quest.location = 'Mọi nơi';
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
  if (quest.category === 'secret') {
    if (!quest.giverNpcId) throw new DomainError('INVALID_QUEST_NPC', 'Nhiệm vụ ẩn cần chọn NPC giao', 400);
    quest.initialStatus = 'available';
    quest.initialProgress = 0;
  }
  if (quest.hidden != null && typeof quest.hidden !== 'boolean') throw new DomainError('INVALID_QUEST', 'Tùy chọn tạm tắt nhiệm vụ không hợp lệ', 400);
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
  const bound = () => bindAreas(bindNpcs(definitions, npcDirectory(world)), world, catalog);

  async function snapshot(userId) {
    return store.questSnapshot(userId, bound(), combatPowerOf);
  }

  // Những việc một NPC đang có cho người chơi, gồm cả nhiệm vụ bí ẩn vừa đủ điều kiện. Bên gọi phải kiểm khoảng cách.
  async function talk(userId, npcId) {
    const result = await store.questSnapshot(userId, bound(), combatPowerOf, npcId);
    const offers = result.quests.filter((quest) => (
      (quest.status === 'available' && quest.giverNpc?.id === npcId)
      || (['active', 'ready'].includes(quest.status) && quest.turnInNpc?.id === npcId)
    ));
    return { npcId, quests: offers };
  }

  // npcId chỉ do máy chủ realtime truyền vào sau khi đã kiểm vị trí; REST không truyền nên không lách được.
  async function mutate(userId, requestId, questId, action, { npcId = null } = {}) {
    validateRequestId(requestId);
    if (!['accept', 'track', 'claim'].includes(action)) throw new DomainError('INVALID_QUEST_ACTION', 'Thao tác nhiệm vụ không hợp lệ');
    const current = bound();
    const definition = current.find((quest) => quest.id === String(questId || ''));
    const required = action === 'accept' ? definition?.npc?.giver : action === 'claim' ? definition?.npc?.turnIn : null;
    // Nhiệm vụ ẩn: sai chỗ (hoặc mất NPC giao) thì trả như không tồn tại, không lộ tên nhiệm vụ hay NPC.
    const secret = definition?.category === 'secret';
    if (secret && action === 'accept' && !required) throw new DomainError('QUEST_NOT_FOUND', 'Nhiệm vụ không tồn tại', 404);
    if (required && required.id !== npcId) {
      if (secret) throw new DomainError('QUEST_NOT_FOUND', 'Nhiệm vụ không tồn tại', 404);
      throw new DomainError('QUEST_NPC_REQUIRED', `Hãy đến gặp ${required.name} ở ${required.mapName}`, 409);
    }
    const result = await store.questAction(userId, requestId, String(questId || ''), action, current, catalog.listItems(), catalog.roleBalance?.reward, combatPowerOf);
    return result.result;
  }

  async function applyEvent(userId, eventId, event) {
    validateRequestId(eventId);
    return (await store.applyQuestEvent(userId, eventId, event, bound(), combatPowerOf)).result;
  }

  return { snapshot, talk, mutate, applyEvent, list, applyOverrides };
}

module.exports = { createQuestService, validateQuestDefinition, assertQuestGraph };
