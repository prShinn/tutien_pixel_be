const { DomainError } = require('../domain');
const { BALANCE } = require('../data/balance');
const { PROFESSIONS, createProfessionSkills } = require('../data/profession-skills');
const { parseRoleBalance } = require('../data/role-balance');
const { QUEST_DEFINITIONS, PROGRESSION_GATES } = require('../quests/quest-catalog');
const { validateQuestDefinition, assertQuestGraph } = require('../quests/quest-service');
const { npcDirectory, lockedQuestNpcs } = require('../quests/quest-npcs');

const EDITABLE = new Set(['quests', 'items', 'skills', 'monsters', 'alchemyRecipes', 'lootTables', 'roleBalance']);
const VALID_ITEM_TYPES = new Set(BALANCE.itemTaxonomy?.types || [
  'EQUIPMENT', 'ENHANCE_GEM', 'PROTECT_CHARM', 'POTION', 'CONSUME', 'STONE',
  'ELEMSTONE', 'LINDAN', 'BREAKTHROUGH_PILL', 'MATERIAL', 'MAT', 'BAG_EXPAND', 'STAT_RESET', 'EXCHANGE_XU',
]);
const VALID_EQUIP_SLOTS = new Set(['weapon', 'armor', 'pants', 'boots', 'hat', 'gloves', 'ring', 'amulet', 'belt', 'gem']);
const VALID_RARITIES = new Set(Object.keys(BALANCE.itemTaxonomy?.rarities || { NORMAL: 1, MAGIC: 1, EXL: 1, ANCIENT: 1 }));
const VALID_SPARKLE_PRESETS = new Set(BALANCE.itemTaxonomy?.sparklePresets || ['NONE', 'DEWDROP', 'SHIMMER', 'MYTHIC_PRISM', 'ELEMENTAL']);
// Hiệu ứng mà combat realtime thực sự xử lý (gameplay-service.js) cộng các hiệu ứng đang dùng trong dữ liệu gốc;
// effect lạ sẽ âm thầm không có tác dụng nên Admin phải từ chối ngay lúc lưu.
const VALID_SKILL_EFFECTS = new Set([
  '', 'passive', 'heal', 'restore_mp', 'cleanse', 'shield',
  'buff_atk', 'buff_def', 'buff_crit', 'buff_spd', 'buff_cast', 'buff_hp_regen', 'buff_mp_regen', 'buff_vitals',
  'armor_break', 'burn', 'curse', 'freeze', 'root', 'slow', 'stun',
]);
// Mọi modifier nội tại là phân số cộng thẳng vào công thức (0.005 = 0.5%); giá trị > 1 (100%) gần như chắc chắn là nhập nhầm đơn vị.
const VALID_PASSIVE_MODIFIERS = new Set([
  'skillDamagePct', 'pDefPenPct', 'maxHpPct', 'hpRegenPct', 'maxMpPct', 'shieldPct',
  'critPct', 'defensePct', 'speedPct', 'resistPct', 'cooldownPct', 'statusEffectPct',
]);
const MAX_SKILL_DAMAGE_MULTIPLIER = 50;
const seed = require('../data/mock-data');
// Kỹ năng nghề được sinh từ data/profession-skills.js; Admin cần thấy và sửa được như kỹ năng seed.
const PAGED = { items: seed.items, monsters: seed.monsterDefs || [], skills: [...seed.skills, ...createProfessionSkills()] };
const READ_ONLY = new Set(['accounts', 'npcs']);

function recordId(collection, record) {
  if (collection === 'skills') return String(record.code || record.id || '');
  return String(record.id || record.code || record.maDo || '');
}

function parseMonster(input, catalog) {
  const id = input.id;
  const code = input.code;
  const type = input.type;
  const linhCan = input.linhCan;
  const level = input.level;
  const hp = input.hp;
  const atk = input.atk;
  const def = input.def;
  const speed = input.speed;
  const respawnMs = input.respawnMs == null ? 10000 : input.respawnMs;
  const img = input.img;
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const validInt = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
  const root = catalog.getRootByCode(linhCan);
  if (typeof id !== 'string' || !/^[A-Z0-9_]{1,64}$/.test(id) || code !== id || !name || name.length > 80
      || !['NORMAL', 'ELITE', 'BOSS'].includes(type) || !root
      || !validInt(level, 1, 1000) || !validInt(hp, 1, 10000000) || !validInt(atk, 1, 100000)
      || !validInt(def, 0, 100000) || !Number.isFinite(speed) || speed < 0.1 || speed > 10
      || !validInt(respawnMs, 1000, 3600000)) {
    throw new DomainError('INVALID_MONSTER', 'Thông tin quái vật không hợp lệ');
  }
  const localAsset = typeof img === 'string' && /^(?:\.\/)?assets\/[A-Za-z0-9_/-]+\.png$/.test(img);
  const prefix = 'data:image/png;base64,';
  // Studio sprites: single 32/48/64 image, or a 256 px 4x4 sheet (idle/walk/attack/hit) like catalog monsters.
  const anim = input.animation;
  const gridSheet = anim != null && typeof anim === 'object' && anim.kind === 'grid' && anim.cols === 4 && anim.rows === 4
    && validInt(anim.width, 12, 40) && validInt(anim.height, 12, 40);
  if (anim != null && !gridSheet && !localAsset) {
    throw new DomainError('INVALID_MONSTER_IMAGE', 'Animation sprite quái không hợp lệ');
  }
  if (!localAsset && (typeof img !== 'string' || !img.startsWith(prefix) || img.length > (gridSheet ? 220000 : 24000))) {
    throw new DomainError('INVALID_MONSTER_IMAGE', 'Sprite phải là PNG hợp lệ và không được vượt giới hạn dung lượng');
  }
  if (!localAsset) {
    const data = img.slice(prefix.length);
    const png = Buffer.from(data, 'base64');
    const size = png.length >= 33 ? png.readUInt32BE(16) : 0;
    if (png.toString('base64') !== data || !(gridSheet ? size === 256 : [32, 48, 64].includes(size))
        || png.subarray(0, 16).toString('hex') !== '89504e470d0a1a0a0000000d49484452'
        || png.readUInt32BE(20) !== size) {
      throw new DomainError('INVALID_MONSTER_IMAGE', 'Sprite phải là PNG vuông 32, 48, 64 px hoặc sheet 4×4 256 px');
    }
  }
  const lootTableId = input.lootTableId;
  if (lootTableId != null && lootTableId !== ''
      && (typeof lootTableId !== 'string' || !(catalog.listLootTables?.() || []).some((table) => table.id === lootTableId))) {
    throw new DomainError('INVALID_MONSTER_LOOT_TABLE', `Bảng rớt của quái không tồn tại: ${String(lootTableId).slice(0, 64)}`);
  }
  const color = /^#[0-9a-f]{6}$/i.test(input.color || '') ? input.color : root.color;
  const animation = gridSheet ? { kind: 'grid', cols: 4, rows: 4, width: anim.width, height: anim.height } : (localAsset ? anim : undefined);
  return { ...input, animation, id, code, name, img, type, linhCan, nguHanh: Array.isArray(input.nguHanh) ? input.nguHanh : [linhCan], color,
    level, hp, maxHp: validInt(input.maxHp, 1, 10000000) ? input.maxHp : hp, atk, def, speed, respawnMs };
}

function parseItem(input, catalog) {
  const id = String(input.id || input.maDo || '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    throw new DomainError('INVALID_ITEM', 'Mã vật phẩm chỉ gồm chữ cái, số, _ hoặc - (tối đa 64 ký tự)');
  }
  const name = String(input.name || input.tenDo || '').trim();
  if (!name || name.length > 80) {
    throw new DomainError('INVALID_ITEM', 'Tên vật phẩm dài 1-80 ký tự');
  }
  const loai = String(input.type || input.loai || 'MATERIAL').trim().toUpperCase();
  if (!VALID_ITEM_TYPES.has(loai)) {
    throw new DomainError('INVALID_ITEM_TYPE', `Loại vật phẩm không hợp lệ: ${loai}`);
  }
  const rarity = String(input.rarity || 'NORMAL').trim().toUpperCase();
  if (!VALID_RARITIES.has(rarity)) {
    throw new DomainError('INVALID_ITEM_RARITY', 'Phẩm chất vật phẩm không hợp lệ');
  }
  const requiredRealmStt = input.requiredRealmStt == null ? 1 : Number(input.requiredRealmStt);
  if (!Number.isSafeInteger(requiredRealmStt) || requiredRealmStt < 1 || requiredRealmStt > 13) {
    throw new DomainError('INVALID_ITEM', 'Yêu cầu cảnh giới phải là số nguyên 1..13');
  }
  const itemLevel = input.itemLevel == null ? requiredRealmStt * 10 : Number(input.itemLevel);
  if (!Number.isSafeInteger(itemLevel) || itemLevel < 1 || itemLevel > 999) {
    throw new DomainError('INVALID_ITEM', 'Cấp độ vật phẩm phải từ 1 đến 999');
  }
  const currency = String(input.currency || 'XU').trim().toUpperCase() === 'LINH_THACH' ? 'LINH_THACH' : 'XU';
  const giaMua = input.giaMua == null ? 0 : Number(input.giaMua);
  const giaBan = input.giaBan == null ? 0 : Number(input.giaBan);
  if (!Number.isSafeInteger(giaMua) || giaMua < 0 || giaMua > 100_000_000
      || !Number.isSafeInteger(giaBan) || giaBan < 0 || giaBan > 100_000_000) {
    throw new DomainError('INVALID_ITEM_PRICE', 'Giá mua/bán không hợp lệ');
  }

  let slot = input.slot != null ? String(input.slot).trim().toLowerCase().replace(/^helmet$/, 'hat') : undefined;
  if (loai === 'EQUIPMENT') {
    if (!slot || !VALID_EQUIP_SLOTS.has(slot)) {
      throw new DomainError('INVALID_ITEM_SLOT', 'Trang bị cần vị trí slot hợp lệ (weapon, armor, ...)');
    }
  } else if (slot && !VALID_EQUIP_SLOTS.has(slot)) {
    slot = undefined;
  }

  const linhCan = input.linhCan != null && String(input.linhCan).trim()
    ? String(input.linhCan).trim().toUpperCase()
    : undefined;
  if (linhCan && linhCan !== 'COMMON' && !catalog.getRootByCode(linhCan)) {
    throw new DomainError('INVALID_ITEM_ELEMENT', 'Linh căn vật phẩm không hợp lệ');
  }

  let img = input.img != null ? String(input.img).trim() : '';
  if (img) {
    const localAsset = /^(?:\.\/)?assets\/[A-Za-z0-9_/-]+\.(?:png|svg|webp)$/.test(img);
    const prefix = 'data:image/png;base64,';
    if (!localAsset) {
      if (!img.startsWith(prefix) || img.length > 24000) {
        throw new DomainError('INVALID_ITEM_IMAGE', 'Ảnh item phải là đường dẫn assets hoặc PNG base64 <= 24.000 ký tự');
      }
      const data = img.slice(prefix.length);
      const png = Buffer.from(data, 'base64');
      const w = png.length >= 33 ? png.readUInt32BE(16) : 0;
      const h = png.length >= 33 ? png.readUInt32BE(20) : 0;
      if (png.toString('base64') !== data
          || png.subarray(0, 16).toString('hex') !== '89504e470d0a1a0a0000000d49484452'
          || w !== h || ![16, 24, 32, 48, 64].includes(w)) {
        throw new DomainError('INVALID_ITEM_IMAGE', 'PNG icon item phải là ảnh vuông 16/24/32/48/64 px');
      }
    }
  }

  let stats = {};
  if (input.stats && typeof input.stats === 'object' && !Array.isArray(input.stats)) {
    for (const [k, rawVal] of Object.entries(input.stats)) {
      const val = Number(rawVal);
      if (!Number.isFinite(val)) throw new DomainError('INVALID_ITEM_STATS', `Chỉ số ${k} không hợp lệ`);
      if (k === 'crit') {
        if (val < 0 || val > 1) throw new DomainError('INVALID_ITEM_STATS', 'Chỉ số bạo kích nằm trong 0..1');
        if (val !== 0) stats[k] = Math.round(val * 10000) / 10000;
      } else {
        if (val < -10000 || val > 100000) throw new DomainError('INVALID_ITEM_STATS', `Chỉ số ${k} vượt giới hạn`);
        if (val !== 0) stats[k] = Math.trunc(val);
      }
    }
  }

  let sparkle = undefined;
  if (input.sparkle && typeof input.sparkle === 'object' && !Array.isArray(input.sparkle)) {
    const preset = String(input.sparkle.preset || 'DEWDROP').trim().toUpperCase();
    if (!VALID_SPARKLE_PRESETS.has(preset)) {
      throw new DomainError('INVALID_ITEM_SPARKLE', 'Hiệu ứng lấp lánh 2D không hợp lệ');
    }
    const sparkleColor = /^#[0-9a-f]{6}$/i.test(input.sparkle.color || '') ? input.sparkle.color : '#ffd966';
    const intensity = Math.max(1, Math.min(3, Math.floor(Number(input.sparkle.intensity || 2))));
    sparkle = { enabled: Boolean(input.sparkle.enabled ?? preset !== 'NONE'), preset, color: sparkleColor, intensity };
  }

  const strOpt = (val, maxLen = 400) => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    return trimmed ? trimmed.slice(0, maxLen) : undefined;
  };
  const intOpt = (val, min = 0, max = 100_000_000) => {
    if (val === undefined || val === null || val === '') return undefined;
    const num = Number(val);
    return Number.isSafeInteger(num) && num >= min && num <= max ? num : undefined;
  };
  const numOpt = (val, min = 0, max = 1) => {
    if (val === undefined || val === null || val === '') return undefined;
    const num = Number(val);
    return Number.isFinite(num) && num >= min && num <= max ? num : undefined;
  };
  const weaponKind = strOpt(input.weaponKind, 32)?.toLowerCase();
  const gemTier = strOpt(input.gemTier, 32)?.toUpperCase();
  const moTa = strOpt(input.moTa ?? input.mota ?? input.description, 400);
  const icon = strOpt(input.icon, 16);
  const shopCategory = strOpt(input.shopCategory, 48);
  const shopTab = strOpt(input.shopTab, 48);
  const realmCode = strOpt(input.realmCode, 64);
  const pillGroup = strOpt(input.pillGroup, 64);
  const quality = strOpt(input.quality, 48);
  const qualityLabel = strOpt(input.qualityLabel, 64);
  const nextQualityItemCode = strOpt(input.nextQualityItemCode, 64);
  const giaTriTuVi = intOpt(input.giaTriTuVi);
  const tuViLinhCanVal = intOpt(input.tuViLinhCanVal);
  const healHp = intOpt(input.healHp);
  const healMp = intOpt(input.healMp);
  const bagSlots = intOpt(input.bagSlots, 1, 80);
  const xuAmount = intOpt(input.xuAmount);
  const qualityTier = intOpt(input.qualityTier, 1, 10);
  const breakthroughRate = numOpt(input.breakthroughRate, 0, 1);

  return {
    id,
    maDo: id,
    name,
    tenDo: strOpt(input.tenDo, 80) || name,
    loai,
    type: loai,
    ...(icon ? { icon } : {}),
    ...(moTa ? { moTa } : {}),
    ...(shopCategory ? { shopCategory } : {}),
    ...(shopTab ? { shopTab } : {}),
    ...(slot ? { slot } : {}),
    ...(linhCan ? { linhCan } : {}),
    ...(weaponKind ? { weaponKind } : {}),
    ...(gemTier ? { gemTier } : {}),
    requiredRealmStt,
    itemLevel,
    rarity,
    hasLuck: Boolean(input.hasLuck),
    currency,
    giaMua,
    giaBan,
    ...(img ? { img } : {}),
    stats,
    ...(sparkle ? { sparkle } : {}),
    ...(giaTriTuVi !== undefined ? { giaTriTuVi } : {}),
    ...(tuViLinhCanVal !== undefined ? { tuViLinhCanVal } : {}),
    ...(healHp !== undefined ? { healHp } : {}),
    ...(healMp !== undefined ? { healMp } : {}),
    ...(bagSlots !== undefined ? { bagSlots } : {}),
    ...(xuAmount !== undefined ? { xuAmount } : {}),
    ...(realmCode ? { realmCode } : {}),
    ...(pillGroup ? { pillGroup } : {}),
    ...(quality ? { quality } : {}),
    ...(qualityTier !== undefined ? { qualityTier } : {}),
    ...(qualityLabel ? { qualityLabel } : {}),
    ...(breakthroughRate !== undefined ? { breakthroughRate } : {}),
    ...(nextQualityItemCode ? { nextQualityItemCode } : {}),
  };
}

function parseAlchemyRecipe(input, catalog) {
  const code = String(input.code || input.id || '').trim();
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(code)) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', 'Mã công thức luyện đan chỉ gồm chữ, số, _ hoặc - (2-64 ký tự)');
  }
  const name = String(input.name || '').trim();
  if (!name || name.length > 80) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', 'Tên công thức luyện đan dài 1-80 ký tự');
  }
  const category = String(input.category || 'BREAKTHROUGH').trim().toUpperCase();
  if (!['BREAKTHROUGH', 'SUPPORT', 'CULTIVATION', 'BASIC', 'MID', 'HIGH', 'EXTREME'].includes(category)) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', 'Phân loại công thức không hợp lệ');
  }
  const outputItemCode = String(input.outputItemCode || '').trim();
  if (!outputItemCode || !catalog.getItemByCode(outputItemCode)) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', `Vật phẩm đầu ra không tồn tại: ${outputItemCode || '(trống)'}`);
  }
  const upgradedItemCode = input.upgradedItemCode == null ? '' : String(input.upgradedItemCode).trim();
  if (upgradedItemCode && !catalog.getItemByCode(upgradedItemCode)) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', `Vật phẩm đột biến không tồn tại: ${upgradedItemCode}`);
  }
  const outputQuantity = input.outputQuantity == null ? 1 : Number(input.outputQuantity);
  const craftSuccessRate = Number(input.craftSuccessRate);
  const mutationChance = (input.mutationChance === undefined || input.mutationChance === null || input.mutationChance === '')
    ? 0.05
    : Number(input.mutationChance);
  const requiredRealmStt = input.requiredRealmStt == null ? 1 : Number(input.requiredRealmStt);
  const costXu = input.costXu == null ? 0 : Number(input.costXu);
  const costLinhThach = input.costLinhThach == null ? 0 : Number(input.costLinhThach);
  const maxRate = Number(BALANCE.alchemy?.maxCraftSuccessRate ?? 0.7);
  if (!Number.isSafeInteger(outputQuantity) || outputQuantity < 1 || outputQuantity > 99
      || !Number.isFinite(craftSuccessRate) || craftSuccessRate <= 0 || craftSuccessRate > maxRate
      || !Number.isFinite(mutationChance) || mutationChance < 0 || mutationChance > 0.5
      || !Number.isSafeInteger(requiredRealmStt) || requiredRealmStt < 1 || requiredRealmStt > 13
      || !Number.isSafeInteger(costXu) || costXu < 0 || costXu > 100_000_000
      || !Number.isSafeInteger(costLinhThach) || costLinhThach < 0 || costLinhThach > 100_000_000) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', `Thông số tỷ lệ/chi phí luyện đan không hợp lệ (tỷ lệ thành công <= ${maxRate})`);
  }
  if (!Array.isArray(input.ingredients) || input.ingredients.length === 0 || input.ingredients.length > 10) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', 'Công thức phải có 1 đến 10 nguyên liệu');
  }
  const seen = new Set();
  const ingredients = input.ingredients.map((entry) => {
    const itemCode = String(entry?.itemCode || '').trim();
    const quantity = Number(entry?.quantity);
    if (!itemCode || !catalog.getItemByCode(itemCode) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) {
      throw new DomainError('INVALID_ALCHEMY_RECIPE', `Nguyên liệu không hợp lệ: ${itemCode || '(trống)'}`);
    }
    if (seen.has(itemCode)) throw new DomainError('INVALID_ALCHEMY_RECIPE', `Trùng nguyên liệu: ${itemCode}`);
    seen.add(itemCode);
    return { itemCode, quantity };
  });
  const quality = input.quality ? String(input.quality).trim().toUpperCase() : undefined;
  if (quality && !['HA_PHAM', 'TRUNG_PHAM', 'THUONG_PHAM', 'CUC_PHAM', 'HA', 'TRUNG', 'THUONG', 'CUC'].includes(quality)) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', 'Phẩm chất đan không hợp lệ');
  }
  const pillGroup = typeof input.pillGroup === 'string' ? input.pillGroup.trim().slice(0, 64) : undefined;
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 300) : '';
  const qualityLabel = typeof input.qualityLabel === 'string' ? input.qualityLabel.trim().slice(0, 64) : undefined;
  const qualityTier = input.qualityTier == null ? undefined : Number(input.qualityTier);
  if (qualityTier !== undefined && (!Number.isSafeInteger(qualityTier) || qualityTier < 1 || qualityTier > 4)) {
    throw new DomainError('INVALID_ALCHEMY_RECIPE', 'Bậc phẩm chất phải từ 1 đến 4');
  }
  return {
    id: code,
    code,
    name,
    category,
    ...(pillGroup ? { pillGroup } : {}),
    ...(quality ? { quality } : {}),
    ...(qualityTier !== undefined ? { qualityTier } : {}),
    ...(qualityLabel ? { qualityLabel } : {}),
    ...(description ? { description } : {}),
    outputItemCode,
    ...(upgradedItemCode ? { upgradedItemCode } : {}),
    outputQuantity,
    craftSuccessRate,
    mutationChance,
    requiredRealmStt,
    costXu,
    costLinhThach,
    ingredients,
  };
}

// existing=true khi sửa bản ghi đã có: một mã kỹ năng gốc (CỬU_U_AM_GIOI) có dấu nên vẫn phải sửa được;
// mã mới luôn chỉ gồm ASCII.
function parseSkill(input, catalog, { existing = false } = {}) {
  const code = String(input.code || input.id || '').trim();
  if (!(existing ? /^[\p{L}\p{N}_-]{2,64}$/u : /^[A-Za-z0-9_-]{2,64}$/).test(code)) {
    throw new DomainError('INVALID_SKILL', 'Mã kỹ năng chỉ gồm chữ, số, _ hoặc - (2-64 ký tự)');
  }
  const name = String(input.name || '').trim();
  if (!name || name.length > 80) {
    throw new DomainError('INVALID_SKILL', 'Tên kỹ năng dài 1-80 ký tự');
  }
  const linhCan = String(input.linhCan || 'COMMON').trim().toUpperCase();
  // Kỹ năng nghề (Mô hình A) mang profession + linhCan 'ANY' (mọi linh căn, linh căn chỉ ấn hệ).
  const profession = input.profession == null || String(input.profession).trim() === ''
    ? null : String(input.profession).trim().toUpperCase();
  if (profession && !Object.hasOwn(PROFESSIONS, profession)) {
    throw new DomainError('INVALID_SKILL', `Nghề không hợp lệ: ${profession}`);
  }
  if (linhCan === 'ANY' ? !profession : (linhCan !== 'COMMON' && !catalog.getRootByCode(linhCan))) {
    throw new DomainError('INVALID_SKILL', linhCan === 'ANY' ? 'Linh căn ANY chỉ dùng cho kỹ năng có nghề' : `Linh căn không hợp lệ: ${linhCan}`);
  }
  const tier = input.tier == null ? 1 : Number(input.tier);
  const type = String(input.type || 'COMMON').trim().toUpperCase();
  const category = String(input.category || 'ACTIVE').trim().toUpperCase();
  const mpTieuHao = input.mpTieuHao == null ? 0 : Number(input.mpTieuHao);
  const hoiChieu = input.hoiChieu == null ? 1 : Number(input.hoiChieu);
  const range = input.range == null ? 1 : Number(input.range);
  const satThuong = input.satThuong == null ? 0 : Number(input.satThuong);
  const dienRong = input.dienRong == null ? 0 : Number(input.dienRong);
  const effectVal = input.effectVal == null ? 0 : Number(input.effectVal);
  const thoiGianBuff = input.thoiGianBuff == null ? 0 : Number(input.thoiGianBuff);
  if (!Number.isSafeInteger(tier) || tier < 1 || tier > 12
      || !['COMMON', 'PHYS', 'MAGIC'].includes(type)
      || !['ACTIVE', 'PASSIVE'].includes(category)
      || !Number.isFinite(mpTieuHao) || mpTieuHao < 0 || mpTieuHao > 100000
      || !Number.isFinite(hoiChieu) || hoiChieu < 0 || hoiChieu > 300
      || !Number.isFinite(range) || range < 0 || range > 30
      || !Number.isFinite(satThuong) || satThuong < 0 || satThuong > MAX_SKILL_DAMAGE_MULTIPLIER
      || !Number.isFinite(dienRong) || dienRong < 0 || dienRong > 20
      || !Number.isFinite(effectVal) || effectVal < -10000 || effectVal > 10000
      || !Number.isFinite(thoiGianBuff) || thoiGianBuff < 0 || thoiGianBuff > 3600) {
    throw new DomainError('INVALID_SKILL', 'Thông số kỹ năng vượt giới hạn cho phép');
  }
  const effect = input.effect == null ? undefined : String(input.effect).trim().toLowerCase();
  if (effect !== undefined && !VALID_SKILL_EFFECTS.has(effect)) {
    throw new DomainError('INVALID_SKILL_EFFECT', `Hiệu ứng kỹ năng không được hỗ trợ: ${effect}`);
  }
  let passiveModifiers;
  if (input.passiveModifiers != null) {
    if (typeof input.passiveModifiers !== 'object' || Array.isArray(input.passiveModifiers)) {
      throw new DomainError('INVALID_SKILL', 'passiveModifiers phải là object');
    }
    passiveModifiers = {};
    for (const [key, raw] of Object.entries(input.passiveModifiers)) {
      const value = Number(raw);
      if (!VALID_PASSIVE_MODIFIERS.has(key) || raw === null || raw === '' || !Number.isFinite(value) || value < 0 || value > 1) {
        throw new DomainError('INVALID_SKILL_PASSIVE', `Modifier nội tại không hợp lệ: ${key} (chỉ nhận phân số 0..1)`);
      }
      passiveModifiers[key] = value;
    }
  }
  let weaponKinds;
  if (input.weaponKinds != null) {
    if (!Array.isArray(input.weaponKinds) || input.weaponKinds.length > 6
        || input.weaponKinds.some((kind) => typeof kind !== 'string' || !/^[a-z][a-z_]{1,31}$/i.test(kind.trim()))) {
      throw new DomainError('INVALID_SKILL', 'weaponKinds phải là mảng tối đa 6 loại vũ khí hợp lệ');
    }
    weaponKinds = [...new Set(input.weaponKinds.map((kind) => kind.trim().toLowerCase()))];
  }
  return {
    ...input,
    code,
    name,
    linhCan,
    profession,
    tier,
    type,
    category,
    mpTieuHao,
    hoiChieu,
    range,
    satThuong,
    dienRong,
    effectVal,
    thoiGianBuff,
    ...(effect !== undefined ? { effect } : {}),
    ...(passiveModifiers ? { passiveModifiers } : {}),
    ...(weaponKinds ? { weaponKinds } : {}),
  };
}

function parseLootTable(input, catalog) {
  const id = String(input.id || '').trim();
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(id)) {
    throw new DomainError('INVALID_LOOT_TABLE', 'Mã bảng rớt đồ chỉ gồm chữ, số, _ hoặc - (2-64 ký tự)');
  }
  if (!Array.isArray(input.entries) || input.entries.length > 50) {
    throw new DomainError('INVALID_LOOT_TABLE', 'Danh sách vật phẩm rớt phải là mảng (tối đa 50 dòng)');
  }
  const entries = input.entries.map((entry) => {
    const itemId = String(entry?.itemId || entry?.itemCode || '').trim();
    const chance = Number(entry?.chance);
    const min = entry?.min == null ? 1 : Number(entry.min);
    const max = entry?.max == null ? min : Number(entry.max);
    if (!itemId || !catalog.getItemByCode(itemId)) {
      throw new DomainError('INVALID_LOOT_TABLE', `Vật phẩm trong bảng rớt không tồn tại: ${itemId || '(trống)'}`);
    }
    if (!Number.isFinite(chance) || chance <= 0 || chance > 1 || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max < min || max > 99) {
      throw new DomainError('INVALID_LOOT_TABLE', `Tỷ lệ hoặc số lượng rớt không hợp lệ cho ${itemId}`);
    }
    return { itemId, chance, min, max };
  });
  const name = String(input.name ?? '').trim();
  if (name.length > 80) throw new DomainError('INVALID_LOOT_TABLE', 'Tên bảng rớt tối đa 80 ký tự');
  return { id, ...(name ? { name } : {}), entries };
}

function createAdminContentService({ store, catalog, world, quests, onCatalogChange = () => {} }) {
  const writes = new Map();
  const isPaged = (collection) => Object.hasOwn(PAGED, collection);

  function serialize(operation) {
    return (collection, ...args) => {
      const pending = (writes.get(collection) || Promise.resolve()).then(() => operation(collection, ...args));
      const settled = pending.catch(() => {});
      writes.set(collection, settled);
      void settled.then(() => { if (writes.get(collection) === settled) writes.delete(collection); });
      return pending;
    };
  }

  // Các bản ghi khác đang tham chiếu tới (collection, id); xóa khi còn tham chiếu sẽ làm quái hết rớt đồ,
  // công thức luyện đan hỏng hoặc nhiệm vụ không hoàn thành được mà không có cảnh báo nào.
  function assertNotGate(quest) {
    if (!quest.hidden && quest.category !== 'secret') return;
    const portals = (world.listSummaries?.() || []).flatMap((entry) => world.getByCode?.(entry.code)?.portals || []);
    if (Object.values(PROGRESSION_GATES).some((gate) => gate.questId === quest.id) || portals.some((portal) => portal.requiredQuestId === quest.id)) {
      throw new DomainError('QUEST_IN_USE', 'Không thể tạm tắt hoặc chuyển thành nhiệm vụ ẩn: có cổng bản đồ đang yêu cầu nhiệm vụ này', 409);
    }
  }

  // Chỉ chặn lỗi kẹt do bản lưu này gây ra.
  function assertReachable(quest) {
    const maps = (world.listSummaries?.() || []).map((entry) => world.getByCode?.(entry.code)).filter(Boolean);
    const current = quests.list?.() || QUEST_DEFINITIONS;
    const before = lockedQuestNpcs(current, maps, PROGRESSION_GATES);
    const after = lockedQuestNpcs([...current.filter((entry) => entry.id !== quest.id), quest], maps, PROGRESSION_GATES);
    const added = [...after].find(([id]) => !before.has(id));
    if (added) throw new DomainError('INVALID_QUEST_NPC', added[1], 400);
  }

  function contentReferences(collection, id) {
    const refs = [];
    const matches = (value) => value === id;
    if (collection === 'lootTables') {
      for (const monster of catalog.listMonsters?.() || []) if (matches(monster.lootTableId)) refs.push(`quái ${monster.id || monster.code}`);
    }
    if (collection === 'monsters') {
      for (const w of world.listAdminWorlds?.() || []) {
        for (const spawn of w.monsterSpawns || []) {
          if (matches(spawn.templateId) || matches(spawn.monsterType)) refs.push(`map ${w.code || w.tenMap || w.id}`);
        }
      }
      for (const quest of quests.list?.() || []) {
        if (matches(quest.targetMonsterId) || matches(quest.targetCode) || (quest.eventType === 'monster_kill' && matches(quest.targetId))) {
          refs.push(`nhiệm vụ ${quest.id}`);
        }
      }
    }
    if (collection === 'items') {
      for (const table of catalog.listLootTables?.() || []) {
        if ((table.entries || []).some((entry) => matches(entry.itemId) || matches(entry.itemCode))) refs.push(`bảng rớt ${table.id}`);
      }
      for (const recipe of catalog.listAlchemyRecipes?.() || []) {
        if (matches(recipe.outputItemCode) || matches(recipe.upgradedItemCode)
            || (recipe.ingredients || []).some((entry) => matches(entry.itemCode))) refs.push(`công thức ${recipe.code || recipe.id}`);
      }
      for (const item of catalog.listItems?.() || []) {
        if (item.id !== id && matches(item.nextQualityItemCode)) refs.push(`vật phẩm ${item.id}`);
      }
      for (const quest of quests.list?.() || []) {
        if (matches(quest.targetItemId) || (quest.rewards || []).some((reward) => reward?.type === 'item' && matches(reward.itemId))
            || (quest.requirements?.items || []).some((cost) => matches(cost.itemId))) refs.push(`nhiệm vụ ${quest.id}`);
      }
    }
    return refs;
  }

  async function findRecord(collection, id) {
    const stored = await store.getAdminContentRecord(collection, id);
    if (stored) return stored.deleted ? null : stored;
    const base = isPaged(collection) ? PAGED[collection] : baseRecords(collection);
    const data = base.find((entry) => recordId(collection, entry) === id);
    return data ? { data, version: 0 } : null;
  }

  async function publishChange(collection, id, saved) {
    if (collection === 'quests') {
      await refreshCatalog(collection);
      try { onCatalogChange(collection, id, saved); }
      catch { process.stderr.write('{"level":"error","event":"catalog_notification_failed"}\n'); }
      return;
    }
    if (!['items', 'skills', 'monsters', 'alchemyRecipes', 'lootTables', 'roleBalance'].includes(collection)) return refreshCatalog(collection);
    if (!catalog.applyAdminRecord(collection, id, saved)) return;
    try { onCatalogChange(collection, id, saved); }
    catch { process.stderr.write('{"level":"error","event":"catalog_notification_failed"}\n'); }
  }
  function baseRecords(collection) {
    if (['items', 'skills', 'alchemyRecipes', 'lootTables', 'roleBalance'].includes(collection)) return catalog.getAdminCollection(collection);
    if (collection === 'monsters') return catalog.listMonsters();
    if (collection === 'quests') return QUEST_DEFINITIONS.map((entry) => ({ ...entry }));
    if (collection === 'npcs') return world.listAdminWorlds().flatMap((entry) => entry.npcs || []);
    return [];
  }

  async function list(collection, query = {}) {
    if (!EDITABLE.has(collection) && !READ_ONLY.has(collection)) throw new DomainError('INVALID_CONTENT_COLLECTION', 'Nhóm nội dung không hợp lệ', 404);
    if (collection === 'accounts') {
      if (typeof store.pageAdminAccounts === 'function' && (query.page !== undefined || query.limit !== undefined || query.q !== undefined)) {
        const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
        const limit = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 24));
        const q = String(query.q || '').trim();
        const { total, rows } = await store.pageAdminAccounts({ page, limit, q });
        return { collection, demo: false, persisted: true, data: rows, pagination: { page, limit, total } };
      }
      return { collection, demo: false, persisted: true, data: await store.listAdminAccounts() };
    }
    if (isPaged(collection) && ["page", "limit", "q", "ids", "itemType", "rarity"].some((key) => query[key] !== undefined)) {
      const page = Number(query.page ?? 1);
      const limit = Number(query.limit ?? 24);
      const q = query.q ?? "";
      const ids = typeof query.ids === "string" ? query.ids.split(",") : [];
      const itemType = query.itemType == null ? "" : String(query.itemType).trim().toUpperCase();
      const rarity = query.rarity == null ? "" : String(query.rarity).trim().toUpperCase();
      if (!Number.isSafeInteger(page) || page < 1 || page > 100000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100
          || typeof q !== "string" || q.length > 100 || (query.ids !== undefined && typeof query.ids !== "string")
          || ids.length > 50 || ids.some((id) => !/^[A-Za-z0-9_-]{1,80}$/.test(id))
          || (query.itemType !== undefined && (typeof query.itemType !== "string" || (itemType && !VALID_ITEM_TYPES.has(itemType))))
          || (query.rarity !== undefined && (typeof query.rarity !== "string" || (rarity && !VALID_RARITIES.has(rarity))))) {
        throw new DomainError("INVALID_CATALOG_PAGE", "Bộ lọc hoặc thông số phân trang không hợp lệ", 400);
      }
      const seeds = new Map(PAGED[collection].map((entry) => [recordId(collection, entry), entry]));
      const searchRows = [...seeds].map(([id, entry]) => ({
        id,
        name: entry.tenDo || entry.name || "",
        code: entry.maDo || entry.code || "",
        type: String(entry.type || entry.loai || "").toUpperCase(),
        rarity: String(entry.rarity || "NORMAL").toUpperCase(),
      }));
      const { total, rows } = await store.pageAdminCatalog(collection, searchRows, { q: q.trim(), ids, itemType, rarity, limit, offset: (page - 1) * limit });
      return { collection, demo: false, persisted: true, data: rows.map((row) => row.data ?? seeds.get(row.id)), pagination: { page, limit, total } };
    }
    const records = baseRecords(collection);
    const merged = new Map(records.map((entry) => [recordId(collection, entry), entry]));
    for (const override of await store.listAdminContentRecords(collection)) {
      if (override.deleted) merged.delete(override.id);
      else merged.set(override.id, override.data);
    }
    if (["page", "limit", "q"].some((key) => query[key] !== undefined)) {
      const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
      const limit = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 24));
      const q = String(query.q || '').trim().toLowerCase();
      let all = [...merged.values()];
      if (q) {
        all = all.filter((entry) => {
          const id = recordId(collection, entry);
          const name = entry.name || entry.title || entry.tenDo || id;
          return `${id} ${name}`.toLowerCase().includes(q);
        });
      }
      const total = all.length;
      const paged = all.slice((page - 1) * limit, (page - 1) * limit + limit);
      return { collection, demo: false, persisted: true, data: paged, pagination: { page, limit, total } };
    }
    return { collection, demo: false, persisted: true, data: [...merged.values()] };
  }

  async function create(collection, input, actorId, requestId) {
    if (!EDITABLE.has(collection) && collection !== 'monsters') throw new DomainError('CONTENT_READ_ONLY', 'Nhóm nội dung này chỉ được xem', 403);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DomainError('INVALID_PAYLOAD', 'Nội dung không hợp lệ');
    if (collection === 'monsters') input = parseMonster(input, catalog);
    if (collection === 'items') input = parseItem(input, catalog);
    if (collection === 'skills') input = parseSkill(input, catalog);
    if (collection === 'alchemyRecipes') input = parseAlchemyRecipe(input, catalog);
    if (collection === 'lootTables') input = parseLootTable(input, catalog);
    if (collection === 'roleBalance') input = parseRoleBalance(input);
    if (collection === 'quests') input = validateQuestDefinition(input, catalog.listItems(), world.listSummaries(), catalog.listMonsters(), npcDirectory(world), (code) => world.getByCode(code));
    if (collection === 'quests') {
      assertQuestGraph(input, quests.list?.() || QUEST_DEFINITIONS);
      assertNotGate(input);
      assertReachable(input);
    }
    const id = recordId(collection, input);
    if (!id) throw new DomainError('CONTENT_ID_REQUIRED', 'Bản ghi cần có id hoặc code');
    if (await findRecord(collection, id)) throw new DomainError('CONTENT_EXISTS', 'Bản ghi đã tồn tại', 409);
    const document = { ...input, id: input.id || id };
    const saved = await store.mutateAdminContent(actorId, collection, id, document, false, requestId, true);
    await publishChange(collection, id, saved);
    return { demo: false, persisted: true, data: saved.data };
  }

  async function update(collection, id, input, actorId, requestId) {
    if (!EDITABLE.has(collection)) throw new DomainError('CONTENT_READ_ONLY', 'Nhóm nội dung này chỉ được xem', 403);
    const found = await findRecord(collection, id);
    if (!found) throw new DomainError('CONTENT_NOT_FOUND', 'Bản ghi nội dung không tồn tại', 404);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DomainError('INVALID_PAYLOAD', 'Nội dung không hợp lệ');
    if (input.id != null && recordId(collection, input) !== id) throw new DomainError('CONTENT_ID_MISMATCH', 'id trong body không khớp đường dẫn', 400);
    const previous = found.data;
    if (collection === 'monsters') input = parseMonster({ ...previous, ...input, id, code: previous.code || id }, catalog);
    if (collection === 'items') {
      const nextType = input.type ?? input.loai;
      const prevType = previous.type ?? previous.loai;
      const typeChanged = nextType && prevType && String(nextType).toUpperCase() !== String(prevType).toUpperCase();
      const base = typeChanged ? { id, maDo: id, ...(previous.img ? { img: previous.img } : {}) } : previous;
      input = parseItem({ ...base, ...input, id }, catalog);
      const stackOnly = (quests.list?.() || []).find((quest) => (quest.requirements?.items || []).some((cost) => cost.itemId === id)
        || (quest.turnInItems && quest.targetItemId === id));
      if (stackOnly && String(input.type || input.loai).toUpperCase() === 'EQUIPMENT') {
        throw new DomainError('CONTENT_IN_USE', `Không thể đổi ${id} thành trang bị: nhiệm vụ ${stackOnly.id} đang thu vật phẩm này`, 409);
      }
    }
    if (collection === 'skills') input = parseSkill({ ...previous, ...input, id, code: previous.code || id }, catalog, { existing: true });
    if (collection === 'alchemyRecipes') input = parseAlchemyRecipe({ ...previous, ...input, id, code: previous.code || id }, catalog);
    if (collection === 'lootTables') input = parseLootTable({ ...previous, ...input, id }, catalog);
    if (collection === 'roleBalance') {
      // Gộp theo từng nhóm hệ số để sửa một số không làm mất các số khác.
      const merged = { ...previous, id };
      for (const [key, value] of Object.entries(input)) {
        // null = bỏ ghi đè (cả nhóm hoặc từng hệ số) để quay về kế thừa từ default/mặc định trong code.
        if (value === null) { delete merged[key]; continue; }
        merged[key] = value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries({ ...previous[key], ...value }).filter(([, number]) => number !== null))
          : value;
      }
      input = parseRoleBalance(merged);
    }
    if (collection === 'quests') {
      input = validateQuestDefinition({ ...previous, ...input, id }, catalog.listItems(), world.listSummaries(), catalog.listMonsters(), npcDirectory(world), (code) => world.getByCode(code));
      assertQuestGraph(input, quests.list?.() || QUEST_DEFINITIONS);
      assertNotGate(input);
      assertReachable(input);
    }
    const document = ['items', 'alchemyRecipes', 'lootTables', 'roleBalance', 'quests'].includes(collection)
      ? { ...input, id: previous.id || id }
      : { ...previous, ...input, id: previous.id || id };
    const saved = await store.mutateAdminContent(actorId, collection, id, document, false, requestId, false, found.version);
    await publishChange(collection, id, saved);
    return { demo: false, persisted: true, data: saved.data };
  }

  async function remove(collection, id, actorId, requestId) {
    if (!EDITABLE.has(collection) || collection === 'quests') throw new DomainError('CONTENT_READ_ONLY', 'Quest được giữ để bảo vệ tiến độ của người chơi', 403);
    if (collection === 'roleBalance') throw new DomainError('CONTENT_READ_ONLY', 'Cấu hình vai trò không xóa được, gửi null cho hệ số cần bỏ ghi đè', 403);
    const found = await findRecord(collection, id);
    if (!found) throw new DomainError('CONTENT_NOT_FOUND', 'Bản ghi nội dung không tồn tại', 404);
    const usedBy = contentReferences(collection, id);
    if (usedBy.length) {
      const shown = usedBy.slice(0, 5).join(', ');
      throw new DomainError('CONTENT_IN_USE', `Không thể xóa ${id}: đang được dùng bởi ${shown}${usedBy.length > 5 ? ` và ${usedBy.length - 5} mục khác` : ''}`, 409, { usedBy: usedBy.slice(0, 20) });
    }
    const saved = await store.mutateAdminContent(actorId, collection, id, null, true, requestId, false, found.version);
    await publishChange(collection, id, saved);
    return { demo: false, persisted: true, removed: id };
  }

  async function refreshCatalog(collection) {
    if (collection === 'quests') {
      quests.applyOverrides(await store.listAdminContentRecords('quests'));
      return;
    }
    if (!['items', 'skills', 'monsters'].includes(collection)) return;
    const current = await list(collection);
    catalog.applyAdminCollection(collection, current.data);
  }

  return { list, create: serialize(create), update: serialize(update), remove: serialize(remove) };
}

module.exports = { createAdminContentService };
