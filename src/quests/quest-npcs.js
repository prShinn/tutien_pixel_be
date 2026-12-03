'use strict';

// Danh bạ NPC có thể giao/trả nhiệm vụ, gom từ mọi bản đồ đã publish. Rương không tính.
const canHoldQuests = (npc) => Boolean(npc) && npc.enabled !== false && npc.type !== 'chest';

function npcDirectory(world) {
  const directory = new Map();
  for (const summary of world?.listSummaries?.() || []) {
    const map = world.getByCode?.(summary.code);
    for (const npc of map?.npcs || []) {
      if (!canHoldQuests(npc)) continue;
      directory.set(npc.id, { id: npc.id, name: String(npc.name || npc.id), mapCode: map.code, mapName: String(map.tenMap || map.code), x: Number(npc.x), y: Number(npc.y) });
    }
  }
  return directory;
}

// Gắn thông tin NPC lúc dùng để NPC đổi tên/chỗ là thấy ngay. NPC không còn thì coi như chưa gắn, tránh khóa người chơi.
function bindNpcs(definitions, directory) {
  return definitions.map((definition) => {
    const giver = directory.get(definition.giverNpcId) || null;
    const turnIn = directory.get(definition.turnInNpcId || definition.giverNpcId) || null;
    if (!giver && !turnIn) return definition;
    return { ...definition, giver: giver?.name || definition.giver, npc: { giver, turnIn } };
  });
}

// Nhiệm vụ mà NPC giao/trả chỉ còn đường đi qua cổng phụ thuộc chính nó (hoặc nhiệm vụ sau nó) sẽ kẹt vĩnh viễn.
// NPC vốn chưa có đường tới (map chưa nối cổng) không tính. Chỉ dùng lúc admin lưu.
function lockedQuestNpcs(definitions, maps, defaultGates = {}) {
  const byCode = new Map(maps.map((map) => [map.code, map]));
  const start = maps.find((map) => map.isDefault) || maps[0];
  const reach = (blocked) => {
    const seen = new Set(start ? [start.code] : []);
    for (const code of seen) {
      for (const portal of byCode.get(code)?.portals || []) {
        const target = portal.toMap || portal.denMap;
        const gate = portal.requiredQuestId ? { questId: portal.requiredQuestId, statuses: ['ready', 'completed'] } : defaultGates[target];
        if (byCode.has(target) && !(gate && blocked(gate))) seen.add(target);
      }
    }
    return seen;
  };
  const open = reach(() => false);
  const mapOf = (npcId) => maps.find((map) => (map.npcs || []).some((npc) => npc.id === npcId && canHoldQuests(npc)))?.code;
  const problems = new Map();
  for (const quest of definitions) {
    if (!quest.giverNpcId || quest.hidden) continue;
    const later = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const other of definitions) {
        if (!later.has(other.id) && (other.requiresQuestId === quest.id || later.has(other.requiresQuestId))) { later.add(other.id); grew = true; }
      }
    }
    const stuck = (npcId, blocked) => { const code = mapOf(npcId); return open.has(code) && !reach(blocked).has(code); };
    if (stuck(quest.giverNpcId, (gate) => gate.questId === quest.id || later.has(gate.questId))
        || stuck(quest.turnInNpcId || quest.giverNpcId, (gate) => later.has(gate.questId) || (gate.questId === quest.id && !gate.statuses.includes('ready')))) {
      problems.set(quest.id, `Nhiệm vụ "${quest.title}" có NPC giao/trả nằm sau cổng mà chính chuỗi này mở, người chơi sẽ bị kẹt`);
    }
  }
  return problems;
}

module.exports = { canHoldQuests, npcDirectory, bindNpcs, lockedQuestNpcs };
