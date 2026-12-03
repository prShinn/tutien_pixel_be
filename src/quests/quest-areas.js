'use strict';

// Khu vực làm nhiệm vụ: điểm đến để người chơi tự tìm đường, và đường đi qua cổng giữa các bản đồ.

const publishedMaps = (world) => (world?.listSummaries?.() || []).map((summary) => world.getByCode?.(summary.code)).filter(Boolean);
const mapName = (map) => String(map.tenMap || map.code);

function areaResolver(world, catalog) {
  const maps = publishedMaps(world);
  const byCode = new Map(maps.map((map) => [map.code, map]));
  const monsters = catalog?.listMonsters?.() || [];
  const templateOf = (map, pack) => {
    const same = (entry) => entry.id === pack.templateId || entry.code === pack.templateId;
    return monsters.find(same) || (map.monsters || []).find(same) || null;
  };
  const matches = (monster, id) => Boolean(monster) && (monster.id === id || monster.code === id);
  const drops = (monster, itemId) => Boolean(monster?.lootTableId)
    && (catalog?.getLootTableById?.(monster.lootTableId) || []).some((entry) => (entry.itemId || entry.itemCode) === itemId);

  const place = (map, pack = null) => {
    const monster = pack ? templateOf(map, pack) : null;
    const x = Number(pack?.centerX);
    const y = Number(pack?.centerY);
    const point = Boolean(pack) && Number.isFinite(x) && Number.isFinite(y);
    return {
      mapCode: map.code,
      mapName: mapName(map),
      x: point ? x : null,
      y: point ? y : null,
      label: point ? `Bãi ${monster?.name || pack.templateId}` : mapName(map),
    };
  };

  const search = (candidates, wanted) => {
    for (const map of candidates) {
      const pack = (map.monsterSpawns || []).find((entry) => wanted(templateOf(map, entry)));
      if (pack) return place(map, pack);
    }
    return null;
  };

  // Bãi quái đầu tiên giúp được mục tiêu; "diệt quái bất kỳ" chỉ chọn bãi khi đã biết bản đồ.
  const hunt = (definition, candidates, anyWhenOpen) => {
    if (definition.eventType === 'collect_item') return search(candidates, (monster) => drops(monster, definition.targetItemId));
    if (definition.targetMonsterId) return search(candidates, (monster) => matches(monster, definition.targetMonsterId));
    return anyWhenOpen ? search(candidates, () => true) : null;
  };

  // Admin chọn khu vực thì dùng đúng khu vực đó; không thì suy ra từ mục tiêu của nhiệm vụ.
  return function resolve(definition) {
    if (definition.eventType === 'reach_realm') return null;
    const chosen = byCode.get(definition.area?.mapCode);
    const limited = byCode.get(definition.targetMapCode);
    if (!chosen && definition.targetMapCode && !limited) return null;
    const map = chosen || limited;
    if (definition.eventType === 'map_enter') return limited ? place(limited) : null;
    const pack = chosen && (chosen.monsterSpawns || []).find((entry) => entry.packId === definition.area.packId);
    if (pack) return place(chosen, pack);
    return hunt(definition, map ? [map] : maps, Boolean(map)) || (map ? place(map) : null);
  };
}

function bindAreas(definitions, world, catalog) {
  const resolve = areaResolver(world, catalog);
  return definitions.map((definition) => {
    const destination = resolve(definition);
    return destination ? { ...definition, destination } : definition;
  });
}

// Điều kiện cấu hình trên chính portal luôn thắng luật mặc định của bản đồ đích.
function portalGate(portal, targetCode, defaultGates = {}) {
  return portal.requiredQuestId
    ? { questId: portal.requiredQuestId, statuses: ['ready', 'completed'], message: portal.lockedMessage }
    : defaultGates[targetCode] || null;
}

// Đường ít cổng nhất từ fromCode tới toCode. isOpen(gate) = null thì bỏ qua mọi khóa.
function findRoute(world, fromCode, toCode, isOpen, defaultGates = {}) {
  const queue = [{ code: fromCode, first: null, hops: 0 }];
  const seen = new Set([fromCode]);
  let blocked = null;
  for (const node of queue) {
    if (node.code === toCode) return { first: node.first, hops: node.hops };
    for (const portal of world.getByCode(node.code)?.portals || []) {
      const target = portal.toMap || portal.denMap;
      if (seen.has(target) || !world.getByCode(target)) continue;
      const gate = isOpen ? portalGate(portal, target, defaultGates) : null;
      if (gate && !isOpen(gate)) { blocked = blocked || gate; continue; }
      seen.add(target);
      queue.push({
        code: target,
        hops: node.hops + 1,
        first: node.first || { x: Number(portal.x), y: Number(portal.y), toMap: target, toMapName: mapName(world.getByCode(target)) },
      });
    }
  }
  return { first: null, hops: 0, blocked };
}

module.exports = { areaResolver, bindAreas, portalGate, findRoute };
