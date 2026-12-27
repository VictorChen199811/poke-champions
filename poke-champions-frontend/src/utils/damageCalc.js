/**
 * Lv.50 冠軍賽傷害計算核心（單次命中）。
 *
 * 依遊戲實際順序逐步取整（與 Smogon 傷害計算機的冠軍賽規則一致）：
 *   威力修正 → 攻擊／防禦能力值修正 → 基礎傷害
 *   → 全體技 → 親子愛第二擊 → 天候 → 擊中要害 → 亂數（16 段）→ STAB → 屬性 → 燒傷 → 最終修正
 * 所有倍率都以 4096 為基準，套用時五捨六入。
 *
 * 特性、道具的 id 一律使用 slug（例：huge-power、life-orb），
 * 與特性圖鑑、道具圖鑑的 name 相同，頁面可直接拿來對應在地化名稱。
 * 招式本身的規則（威力變化、屬性變化、連續攻擊…）在 damageScenario.js。
 */

/* ═══ 基礎工具 ═══ */

export function isStatusLikeMove(move) {
  if (!move) return true
  const cat = String(move.category || '').toUpperCase()
  if (cat === 'STATUS') return true
  const pw = move.power
  if (pw == null || pw === '—' || pw === '') return true
  const n = Number(pw)
  return !Number.isFinite(n) || n < 1
}

/** 遊戲的「五捨六入」：小數部分 > 0.5 才進位 */
export function pokeRound(n) {
  return n % 1 > 0.5 ? Math.ceil(n) : Math.floor(n)
}

/** 以 4096 為基準的倍率套用（遊戲內所有修正都是這樣取整） */
export function applyMod(value, mod4096) {
  return pokeRound((value * mod4096) / 4096)
}

/** 多個修正串接成一個 4096 基準的倍率（遊戲內的 chain modifier） */
export function chainMods(mods) {
  let r = 4096
  for (const m of mods) r = Math.floor((r * m + 2048) / 4096)
  return r
}

/* ═══ 能力等級 Rank ═══ */

const BOOST_TABLE = [1, 1.5, 2, 2.5, 3, 3.5, 4]

/** 依能力等級調整能力值：正等級乘、負等級除，結果無條件捨去 */
export function applyRank(stat, rank) {
  const r = Math.max(-6, Math.min(6, Math.trunc(Number(rank) || 0)))
  if (r >= 0) return Math.floor(stat * BOOST_TABLE[r])
  return Math.floor(stat / BOOST_TABLE[-r])
}

/* ═══ 屬性相剋 ═══ */

const T = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground',
  'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy']
/** 攻擊屬性 → { 防禦屬性: 倍率 }，只列出不是 1 倍的組合 */
const CHART = {
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  fire: { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
  water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
  electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
  grass: { fire: 0.5, water: 2, grass: 0.5, poison: 0.5, ground: 2, flying: 0.5, bug: 0.5, rock: 2, dragon: 0.5, steel: 0.5 },
  ice: { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
  fighting: { normal: 2, ice: 2, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: 0.5 },
  poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
  ground: { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
  flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
  psychic: { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
  bug: { fire: 0.5, grass: 2, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2, ghost: 0.5, dark: 2, steel: 0.5, fairy: 0.5 },
  rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
  dragon: { dragon: 2, steel: 0.5, fairy: 0 },
  dark: { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, fairy: 0.5 },
  steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5, fairy: 2 },
  fairy: { fire: 0.5, fighting: 2, poison: 0.5, dragon: 2, dark: 2, steel: 0.5 },
}
export const TYPES = T

/**
 * 招式對防禦方的屬性倍率。
 * @param {object} [o]
 * @param {boolean} [o.scrappy]     膽量：一般、格鬥招式可以打中幽靈
 * @param {boolean} [o.freezeDry]   冷凍乾燥：對水屬性效果絕佳
 * @param {boolean} [o.flyingPress] 飛身重壓：同時計算格鬥與飛行屬性
 */
export function typeEffectiveness(moveType, defTypes, o = {}) {
  let m = 1
  for (const d of defTypes || []) {
    let e = CHART[moveType]?.[d] ?? 1
    if (o.freezeDry && d === 'water') e = 2
    if (o.flyingPress) e *= CHART.flying[d] ?? 1
    if (e === 0 && o.scrappy && d === 'ghost' && (moveType === 'normal' || moveType === 'fighting')) e = 1
    m *= e
  }
  return m
}

/* ═══ 特性 ═══ */

/**
 * 有傷害效果的特性。side：attacker = 攻擊方持有時生效、defender = 防禦方持有時生效。
 * toggle：需要使用者確認的條件（引火已發動、分析＝後攻、正電／負電的同伴…）。
 * 選單與名稱由頁面依特性圖鑑顯示；這裡只描述計算用的分類。
 */
export const DAMAGE_ABILITIES = {
  // ── 攻擊方 ──
  'huge-power': 'attacker', 'pure-power': 'attacker', 'hustle': 'attacker',
  'adaptability': 'attacker', 'protean': 'attacker', 'libero': 'attacker',
  'technician': 'attacker', 'tough-claws': 'attacker', 'sheer-force': 'attacker',
  'iron-fist': 'attacker', 'strong-jaw': 'attacker', 'sharpness': 'attacker', 'mega-launcher': 'attacker',
  'reckless': 'attacker', 'steely-spirit': 'attacker', 'sand-force': 'attacker',
  'pixilate': 'attacker', 'refrigerate': 'attacker', 'aerilate': 'attacker', 'dragonize': 'attacker',
  'liquid-voice': 'attacker', 'scrappy': 'attacker',
  'guts': 'attacker', 'blaze': 'attacker', 'torrent': 'attacker', 'overgrow': 'attacker', 'swarm': 'attacker',
  'solar-power': 'attacker', 'mega-sol': 'attacker', 'fire-mane': 'attacker', 'sniper': 'attacker',
  'merciless': 'attacker', 'skill-link': 'attacker', 'parental-bond': 'attacker',
  'mold-breaker': 'attacker', 'infiltrator': 'attacker', 'unnerve': 'attacker',
  'flash-fire': 'both', 'analytic': 'attacker', 'stakeout': 'attacker', 'plus': 'attacker', 'minus': 'attacker',
  'electromorphosis': 'attacker', 'supreme-overlord': 'attacker',
  'punk-rock': 'both', 'water-bubble': 'both', 'unaware': 'both', 'fairy-aura': 'both',
  // ── 防禦方 ──
  'multiscale': 'defender', 'fur-coat': 'defender', 'solid-rock': 'defender', 'filter': 'defender',
  'thick-fat': 'defender', 'heatproof': 'defender', 'purifying-salt': 'defender', 'fluffy': 'defender',
  'aura-guard': 'defender', 'marvel-scale': 'defender', 'grass-pelt': 'defender', 'dry-skin': 'defender',
  'storm-drain': 'defender', 'well-baked-body': 'defender',
  'levitate': 'defender', 'eelevate': 'defender', 'volt-absorb': 'defender', 'lightning-rod': 'defender',
  'motor-drive': 'defender', 'water-absorb': 'defender', 'sap-sipper': 'defender', 'earth-eater': 'defender',
  'bulletproof': 'defender', 'soundproof': 'defender', 'queenly-majesty': 'defender', 'armor-tail': 'defender',
  'shell-armor': 'defender', 'battle-armor': 'defender', 'ripen': 'defender',
}

/** 需要使用者確認條件的攻擊方特性 */
export const ABILITY_TOGGLES = ['flash-fire', 'analytic', 'stakeout', 'plus', 'minus', 'electromorphosis']

export function abilityAffects(id, side) {
  const s = DAMAGE_ABILITIES[id]
  return s === 'both' || s === side
}

/** 破格會無視的防禦方特性（Smogon 冠軍賽規則的清單，只列出本計算機有效果的） */
const MOLD_BREAKABLE = new Set(['dry-skin', 'earth-eater', 'eelevate', 'filter', 'flash-fire', 'fluffy',
  'fur-coat', 'grass-pelt', 'heatproof', 'levitate', 'lightning-rod', 'marvel-scale', 'motor-drive',
  'multiscale', 'punk-rock', 'purifying-salt', 'queenly-majesty', 'armor-tail', 'sap-sipper', 'shell-armor',
  'battle-armor', 'solid-rock', 'soundproof', 'thick-fat', 'unaware', 'volt-absorb', 'water-absorb',
  'water-bubble', 'bulletproof', 'aura-guard', 'storm-drain', 'well-baked-body'])

/** 破格是否讓防禦方特性失效 */
export function effectiveDefAbility(atkAbility, defAbility) {
  return atkAbility === 'mold-breaker' && MOLD_BREAKABLE.has(defAbility) ? null : defAbility
}

/** ~皮膚系 */
const ATE = { pixilate: 'fairy', refrigerate: 'ice', aerilate: 'flying', dragonize: 'dragon' }
const PINCH = { blaze: 'fire', torrent: 'water', overgrow: 'grass', swarm: 'bug' }

/**
 * 特性造成的屬性轉換：~皮膚系把一般屬性招式改成指定屬性並 ×1.2；濕潤之聲把聲音招式改成水屬性。
 * @returns {{ type: string, ateBoost: boolean }}
 */
export function applyTypeChangeAbility(moveType, atkAbility, moveFlags = '') {
  if (ATE[atkAbility] && moveType === 'normal') return { type: ATE[atkAbility], ateBoost: true }
  if (atkAbility === 'liquid-voice' && moveFlags.includes('S')) return { type: 'water', ateBoost: false }
  return { type: moveType, ateBoost: false }
}

/**
 * 防禦方特性或道具讓招式無效（吸收、飄浮、防彈、隔音、女王的威嚴…）。
 * @returns {string|null} 造成無效的特性或道具 id
 */
export function abilityImmunity({ moveType, moveFlags = '', defAbility, defItem }) {
  const a = defAbility
  if (moveType === 'grass' && a === 'sap-sipper') return a
  if (moveType === 'fire' && (a === 'flash-fire' || a === 'well-baked-body')) return a
  if (moveType === 'water' && (a === 'dry-skin' || a === 'water-absorb' || a === 'storm-drain')) return a
  if (moveType === 'electric' && ['lightning-rod', 'motor-drive', 'volt-absorb'].includes(a)) return a
  if (moveType === 'ground' && ['levitate', 'eelevate', 'earth-eater'].includes(a)) return a
  if (moveFlags.includes('B') && a === 'bulletproof') return a
  if (moveFlags.includes('S') && a === 'soundproof') return a
  if (moveFlags.includes('q') && (a === 'queenly-majesty' || a === 'armor-tail')) return a
  if (moveType === 'ground' && defItem === 'air-balloon') return defItem
  return null
}

/** 用物攻計算、卻打對手物防的特殊招式 */
export const SPECIAL_VS_DEFENSE_MOVES = ['psyshock', 'psystrike', 'secret-sword']

/** 青草場地下威力減半的地面招式 */
const GRASSY_HALVED_MOVES = ['earthquake', 'bulldoze', 'magnitude']

/* ═══ 天候 ═══ */

export const WEATHERS = [
  { id: 'sun',  label: 'weatherSun' },
  { id: 'rain', label: 'weatherRain' },
  { id: 'sand', label: 'weatherSand' },
  { id: 'snow', label: 'weatherSnow' },
]

/* ═══ 場地 ═══ */

export const TERRAINS = [
  { id: 'electric', boostType: 'electric', label: 'terrainElectric' },
  { id: 'grassy',   boostType: 'grass',    label: 'terrainGrassy' },
  { id: 'psychic',  boostType: 'psychic',  label: 'terrainPsychic' },
  { id: 'misty',                           label: 'terrainMisty' },
]

/* ═══ 壁 ═══ */

export const SCREENS = [
  { id: 'reflect',     physical: true,  label: 'screenReflect' },
  { id: 'lightScreen', special: true,   label: 'screenLightScreen' },
  { id: 'auroraVeil',                   label: 'screenAuroraVeil' },
]

/* ═══ 道具 ═══ */

/**
 * 選單只列冠軍賽可用的道具（依 Smogon 冠軍賽資料）。id 即道具 slug，用來對應道具圖鑑名稱與圖示。
 * 講究頭帶、講究眼鏡、突擊背心、進化奇石不在冠軍賽，
 * 已從選單移除；calculateDamage 仍保留它們的計算，日後開放時加回選單即可。
 */
/** 屬性強化道具：該屬性招式威力 ×1.2 */
export const TYPE_BOOST_ITEMS = [
  { id: 'silk-scarf',     type: 'normal' },
  { id: 'charcoal',       type: 'fire' },
  { id: 'mystic-water',   type: 'water' },
  { id: 'magnet',         type: 'electric' },
  { id: 'miracle-seed',   type: 'grass' },
  { id: 'never-melt-ice', type: 'ice' },
  { id: 'black-belt',     type: 'fighting' },
  { id: 'poison-barb',    type: 'poison' },
  { id: 'soft-sand',      type: 'ground' },
  { id: 'sharp-beak',     type: 'flying' },
  { id: 'twisted-spoon',  type: 'psychic' },
  { id: 'silver-powder',  type: 'bug' },
  { id: 'hard-stone',     type: 'rock' },
  { id: 'spell-tag',      type: 'ghost' },
  { id: 'dragon-fang',    type: 'dragon' },
  { id: 'black-glasses',  type: 'dark' },
  { id: 'metal-coat',     type: 'steel' },
  { id: 'fairy-feather',  type: 'fairy' },
]

/** 不影響傷害、但會影響拍落、雜技、靈騷等招式的「持有道具」 */
export const OTHER_ITEM = 'other-item'

export const ATK_ITEMS = [
  { id: 'choice-band' }, { id: 'choice-specs' },
  { id: 'life-orb',     label: 'itemLifeOrb' },
  { id: 'expert-belt',  label: 'itemExpertBelt' },
  { id: 'muscle-band',  label: 'itemMuscleBand' },
  { id: 'wise-glasses', label: 'itemWiseGlasses' },
  { id: 'normal-gem',   label: 'itemNormalGem' },
  { id: 'metronome',    label: 'itemMetronome' },
  { id: 'light-ball',   label: 'itemLightBall' },
  ...TYPE_BOOST_ITEMS.map((i) => ({ id: i.id, boostType: i.type })),
  { id: OTHER_ITEM,     label: 'itemOther' },
]

/** 屬性強化道具是否加成（招式屬性為轉換後的最終屬性） */
export function typeBoostItemActivates(atkItem, moveType) {
  return TYPE_BOOST_ITEMS.some((i) => i.id === atkItem && i.type === moveType)
}

/**
 * 半減果：受到該屬性「效果絕佳」的招式時傷害 ×0.5；燈漿果則是所有一般屬性招式都 ×0.5。
 */
export const RESIST_BERRIES = [
  { id: 'chilan-berry', type: 'normal' },
  { id: 'occa-berry',   type: 'fire' },
  { id: 'passho-berry', type: 'water' },
  { id: 'wacan-berry',  type: 'electric' },
  { id: 'rindo-berry',  type: 'grass' },
  { id: 'yache-berry',  type: 'ice' },
  { id: 'chople-berry', type: 'fighting' },
  { id: 'kebia-berry',  type: 'poison' },
  { id: 'shuca-berry',  type: 'ground' },
  { id: 'coba-berry',   type: 'flying' },
  { id: 'payapa-berry', type: 'psychic' },
  { id: 'tanga-berry',  type: 'bug' },
  { id: 'charti-berry', type: 'rock' },
  { id: 'kasib-berry',  type: 'ghost' },
  { id: 'haban-berry',  type: 'dragon' },
  { id: 'colbur-berry', type: 'dark' },
  { id: 'babiri-berry', type: 'steel' },
  { id: 'roseli-berry', type: 'fairy' },
]

export const DEF_ITEMS = [
  { id: 'assault-vest' }, { id: 'eviolite' },
  ...RESIST_BERRIES.map((b) => ({ id: b.id, berryType: b.type })),
  { id: 'air-balloon', label: 'itemAirBalloon' },
  { id: OTHER_ITEM,    label: 'itemOther' },
]

/** 半減果是否發動（招式屬性為轉換後的最終屬性） */
export function resistBerryActivates(defItem, moveType, typeMult) {
  const berry = RESIST_BERRIES.find((b) => b.id === defItem)
  if (!berry || berry.type !== moveType) return false
  return typeMult > 1 || moveType === 'normal'
}

/* ═══ 狀態異常 ═══ */

/** 攻擊方、防禦方共用的異常狀態（燒傷減半、毅力、硬撐、禍不單行、神奇鱗片…） */
export const STATUS_CONDITIONS = [
  { id: 'burn',     label: 'statusBurn' },
  { id: 'poison',   label: 'statusPoison' },
  { id: 'paralyze', label: 'statusParalyze' },
  { id: 'sleep',    label: 'statusSleep' },
  { id: 'freeze',   label: 'statusFreeze' },
]
export const ATTACKER_STATUS_CONDITIONS = STATUS_CONDITIONS

/* ═══ 隱形岩 ═══ */

export function stealthRockDamage(hp, defenderTypes) {
  const mult = typeEffectiveness('rock', defenderTypes)
  return Math.max(1, Math.floor(hp * mult / 8))
}

/* ═══ 主計算 ═══ */

/**
 * 計算一次命中的 16 段亂數傷害。
 *
 * @param {object} p
 * @param {number} p.power      招式威力（已含禍不單行、雜技等招式自身的威力變化）
 * @param {number} p.attack     攻擊方使用的能力值（含性格、能力點數，不含等級與道具特性）
 * @param {number} p.defense    防禦方對應的能力值（同上）
 * @param {string} p.moveType   最終招式屬性（已含氣象球、~皮膚系轉換）
 * @param {string} [p.moveFlags] 招式旗標（見 src/data/moveFlags.js）
 * @param {number} p.typeMult   最終屬性相剋倍率（0、0.25 … 4）
 * @param {boolean} p.isStab
 * @param {boolean} p.isPhysical 招式是否為物理招式（決定燒傷、壁、道具）
 * @param {boolean} p.usesDefense 是否打物防（物理招式，或精神衝擊類）
 * @param {boolean} [p.abilityConditionMet] 硬爪、強行的條件（招式不在旗標表內時由使用者確認）
 * @param {number[]} [p.moveBpMods] 招式自身的威力修正（硬撐、拍落…），串接在最前面
 * @param {string|null} [p.atkStatus] 攻擊方異常狀態（燒傷減半、毅力）
 * @param {string|null} [p.defStatus] 防禦方異常狀態（神奇鱗片、無情）
 * @param {boolean} [p.atkPinch] 攻擊方 HP 在 1/3 以下（猛火等）
 * @param {boolean} [p.abilityOn] 需要條件的攻擊方特性已成立（引火、分析…）
 * @param {number} [p.alliesFainted] 已倒下的同伴數（大將）
 * @param {number} [p.metronomeUses] 節拍器：連續使用的次數（第 2 次起為 1）
 * @param {boolean} [p.isPikachu] 電氣球只對皮卡丘有效
 * @param {boolean} [p.ignoreScreens] 劈瓦等會先打破壁
 * @param {number} [p.hitIndex] 第幾次命中（0 起算）；半減果、多重鱗片只在第一次有效
 * @param {boolean} [p.parentalChild] 親子愛的第二擊（×0.25）
 * @param {boolean} p.doubleScreen 雙打時壁為 ×2/3
 * @param {boolean} p.spread    全體技命中 2 個以上目標（×0.75）
 * @param {boolean} p.helpingHand 攻擊方受到同伴的幫助（威力 ×1.5）
 * @param {boolean} p.friendGuard 防禦方同伴有友情防守（×0.75）
 * @param {boolean} p.defenderFullHp 防禦方是否滿 HP（多重鱗片的條件）
 */
export function calculateDamage({
  level = 50,
  power,
  attack,
  defense,
  moveType = '',
  moveSlug = '',
  moveFlags = '',
  typeMult = 1,
  isStab = false,
  isPhysical = true,
  usesDefense = isPhysical,
  atkAbility = null,
  abilityConditionMet,
  ateBoost = false,
  defAbility = null,
  atkItem = null,
  defItem = null,
  atkRank = 0,
  defRank = 0,
  crit = false,
  burned = false,
  atkStatus = burned ? 'burn' : null,
  defStatus = null,
  atkPinch = false,
  abilityOn = false,
  alliesFainted = 0,
  metronomeUses = 0,
  isPikachu = false,
  moveBpMods = [],
  ignoreScreens = false,
  hitIndex = 0,
  parentalChild = false,
  weather = null,
  terrain = null,
  screen = null,
  doubleScreen = false,
  spread = false,
  helpingHand = false,
  friendGuard = false,
  defenderFullHp = true,
  attackerGrounded = true,
  defenderGrounded = true,
  defenderTypes = [],
}) {
  const P = Number(power)
  if (!Number.isFinite(P) || P < 1) return null

  const atk = atkAbility
  const def = effectiveDefAbility(atk, defAbility)
  const has = (f) => moveFlags.includes(f)
  const cond = (flag) => (abilityConditionMet === undefined ? has(flag) : abilityConditionMet)
  const megaSol = atk === 'mega-sol'

  const isCrit = !!crit && def !== 'shell-armor' && def !== 'battle-armor'

  const immune = !(typeMult > 0) || !!abilityImmunity({ moveType, moveFlags, defAbility: def, defItem })

  /* ── 威力修正（串接順序與 Smogon 冠軍賽規則一致） ── */
  const powerMods = [...moveBpMods]
  if (helpingHand) powerMods.push(6144)
  if (terrain) {
    const tr = TERRAINS.find((x) => x.id === terrain)
    if (tr?.boostType && tr.boostType === moveType && attackerGrounded) powerMods.push(5325)
    if (terrain === 'misty' && moveType === 'dragon' && defenderGrounded) powerMods.push(2048)
    if (terrain === 'grassy' && GRASSY_HALVED_MOVES.includes(moveSlug) && defenderGrounded) powerMods.push(2048)
  }
  if ((atk === 'technician' && P <= 60) ||
      (atk === 'mega-launcher' && has('u')) ||
      (atk === 'strong-jaw' && has('b')) ||
      (atk === 'steely-spirit' && moveType === 'steel') ||
      (atk === 'sharpness' && has('l'))) powerMods.push(6144)
  if (atk === 'electromorphosis' && abilityOn && moveType === 'electric') powerMods.push(8192)
  if (moveType === 'fairy' && (atk === 'fairy-aura' || def === 'fairy-aura')) powerMods.push(5448)
  if ((atk === 'sheer-force' && cond('s')) ||
      (atk === 'sand-force' && weather === 'sand' && ['rock', 'ground', 'steel'].includes(moveType)) ||
      (atk === 'analytic' && abilityOn) ||
      (atk === 'tough-claws' && cond('c')) ||
      (atk === 'punk-rock' && has('S'))) powerMods.push(5325)
  if (ateBoost) powerMods.push(4915)
  if ((atk === 'reckless' && has('r')) || (atk === 'iron-fist' && has('P'))) powerMods.push(4915)
  if (def === 'dry-skin' && moveType === 'fire') powerMods.push(5120)
  if (atk === 'supreme-overlord' && alliesFainted > 0) {
    powerMods.push([4096, 4506, 4915, 5325, 5734, 6144][Math.min(5, alliesFainted)])
  }
  const typeBoostActivated = typeBoostItemActivates(atkItem, moveType)
  if (atkItem === 'normal-gem' && moveType === 'normal') powerMods.push(5325)
  else if (typeBoostActivated) powerMods.push(4915)
  else if ((atkItem === 'muscle-band' && isPhysical) || (atkItem === 'wise-glasses' && !isPhysical)) powerMods.push(4505)
  const bp = Math.max(1, applyMod(P, chainMods(powerMods)))

  /* ── 攻擊能力值 ── */
  let atkRankEff = Number(atkRank) || 0
  if ((isCrit && atkRankEff < 0) || def === 'unaware') atkRankEff = 0
  let A = applyRank(Number(attack) || 0, atkRankEff)
  if (atk === 'hustle' && isPhysical) A = pokeRound((A * 3) / 2)
  const atkMods = []
  if (atk === 'solar-power' && weather === 'sun' && !isPhysical) atkMods.push(6144)
  else if ((atk === 'guts' && atkStatus && isPhysical) ||
           (atkPinch && PINCH[atk] === moveType) ||
           ((atk === 'plus' || atk === 'minus') && abilityOn && !isPhysical)) atkMods.push(6144)
  else if (atk === 'flash-fire' && abilityOn && moveType === 'fire') atkMods.push(6144)
  else if (atk === 'fire-mane' && moveType === 'fire') atkMods.push(6144)
  else if ((atk === 'water-bubble' && moveType === 'water') ||
           ((atk === 'huge-power' || atk === 'pure-power') && isPhysical)) atkMods.push(8192)
  else if (atk === 'stakeout' && abilityOn) atkMods.push(8192)
  if ((def === 'thick-fat' && (moveType === 'fire' || moveType === 'ice')) ||
      (def === 'water-bubble' && moveType === 'fire') ||
      (def === 'purifying-salt' && moveType === 'ghost')) atkMods.push(2048)
  if (def === 'heatproof' && moveType === 'fire') atkMods.push(2048)
  if (atkItem === 'light-ball' && isPikachu) atkMods.push(8192)
  if (atkItem === 'choice-band' && isPhysical) atkMods.push(6144)
  if (atkItem === 'choice-specs' && !isPhysical) atkMods.push(6144)
  A = Math.max(1, applyMod(A, chainMods(atkMods)))

  /* ── 防禦能力值 ── */
  let defRankEff = Number(defRank) || 0
  if ((isCrit && defRankEff > 0) || atk === 'unaware' || has('i')) defRankEff = 0
  let D = applyRank(Number(defense) || 0, defRankEff)
  if (!megaSol) {
    if (weather === 'sand' && !usesDefense && defenderTypes.includes('rock')) D = pokeRound((D * 3) / 2)
    if (weather === 'snow' && usesDefense && defenderTypes.includes('ice')) D = pokeRound((D * 3) / 2)
  }
  const defMods = []
  if (def === 'marvel-scale' && defStatus && usesDefense) defMods.push(6144)
  else if (def === 'grass-pelt' && terrain === 'grassy' && usesDefense) defMods.push(6144)
  else if (def === 'fur-coat' && usesDefense) defMods.push(8192)
  if (defItem === 'eviolite') defMods.push(6144)
  if (defItem === 'assault-vest' && !usesDefense) defMods.push(6144)
  D = Math.max(1, applyMod(D, chainMods(defMods)))

  /* ── 基礎傷害 ── */
  const L = Number(level) || 50
  let base = Math.floor(Math.floor(Math.floor((Math.floor((2 * L) / 5 + 2) * bp * A) / D) / 50)) + 2

  const stabMod = !isStab ? 4096 : atk === 'adaptability' ? 8192 : 6144
  const stab = stabMod / 4096
  const meta = { base, power: bp, A, D, stab, crit: isCrit }
  if (immune) {
    return { ...meta, rolls: Array(16).fill(0), min: 0, max: 0, immune: true }
  }

  if (spread) base = applyMod(base, 3072)
  if (parentalChild) base = applyMod(base, 1024)
  if (((weather === 'sun' || megaSol) && moveType === 'fire') || (weather === 'rain' && !megaSol && moveType === 'water')) {
    base = applyMod(base, 6144)
  } else if (((weather === 'sun' || megaSol) && moveType === 'water') || (weather === 'rain' && moveType === 'fire')) {
    base = applyMod(base, 2048)
  }
  if (isCrit) base = Math.floor(base * 1.5)

  /* ── 最終修正（壁、特性、道具） ── */
  const finalMods = []
  let screenApplied = false
  if (screen && !isCrit && !ignoreScreens && atk !== 'infiltrator') {
    const sc = SCREENS.find((s) => s.id === screen)
    if (sc && !(sc.physical && !isPhysical) && !(sc.special && isPhysical)) {
      finalMods.push(doubleScreen ? 2732 : 2048)
      screenApplied = true
    }
  }
  if (atk === 'sniper' && isCrit) finalMods.push(6144)
  // 多重鱗片只在滿 HP 時有效（入場被隱形岩扣血就不會發動），也只擋第一擊
  if (def === 'multiscale' && defenderFullHp && hitIndex === 0 && !parentalChild) finalMods.push(2048)
  if ((def === 'fluffy' || def === 'aura-guard') && has('c')) finalMods.push(2048)
  else if (def === 'punk-rock' && has('S')) finalMods.push(2048)
  if (def === 'ice-scales' && !isPhysical) finalMods.push(2048)
  if ((def === 'solid-rock' || def === 'filter') && typeMult > 1) finalMods.push(3072)
  if (friendGuard) finalMods.push(3072)
  if (def === 'fluffy' && moveType === 'fire') finalMods.push(8192)
  if (atkItem === 'expert-belt' && typeMult > 1) finalMods.push(4915)
  else if (atkItem === 'life-orb') finalMods.push(5324)
  else if (atkItem === 'metronome' && metronomeUses >= 1) {
    finalMods.push(metronomeUses <= 4 ? 4096 + Math.floor(metronomeUses) * 819 : 8192)
  }
  const berryActivated = hitIndex === 0 && atk !== 'unnerve' && resistBerryActivates(defItem, moveType, typeMult)
  if (berryActivated) finalMods.push(def === 'ripen' ? 1024 : 2048)
  const finalMod = chainMods(finalMods)

  const applyBurn = atkStatus === 'burn' && isPhysical && atk !== 'guts' && moveSlug !== 'facade'
  const rolls = []
  for (let r = 85; r <= 100; r++) {
    let d = Math.floor((base * r) / 100)
    d = applyMod(d, stabMod)
    d = Math.floor(d * typeMult)
    if (applyBurn) d = Math.floor(d / 2)
    d = applyMod(d, finalMod)
    rolls.push(Math.max(1, d))
  }
  return {
    ...meta, rolls, min: rolls[0], max: rolls[15],
    berryActivated, typeBoostActivated, screenApplied, burnApplied: applyBurn,
  }
}

/* ═══ 擊倒判定 ═══ */

/** 把「一次攻擊」正規化成「每次命中的 16 段亂數」陣列（連續攻擊招式有多段） */
function toHits(attack) {
  if (!Array.isArray(attack) || !attack.length) return []
  return Array.isArray(attack[0]) ? attack : [attack]
}

/**
 * 依 16 段亂數（每段機率相同）計算最少幾擊能擊倒，以及該擊數的擊倒機率。
 * 每次攻擊可以是一組 16 段亂數，或連續攻擊的「每次命中各一組」。
 *
 * @param {number[] | number[][]} firstAttack 第一次攻擊
 * @param {number[] | number[][]} laterAttack 第二次之後的攻擊（半減果吃掉、多重鱗片失效後可能不同）
 * @param {number} hp 防禦方剩餘 HP（已扣除隱形岩等入場傷害）
 * @param {number} [maxHits=4] 精確計算的最大攻擊次數
 * @returns {{ hits: number, chance: number } | { hits: number, beyond: true } | null}
 *   chance 為 0～1；beyond 表示 maxHits 次內不可能擊倒（hits 為 maxHits + 1）
 */
export function koChance(firstAttack, laterAttack, hp, maxHits = 4) {
  const first = toHits(firstAttack)
  if (!first.length || !first.every((h) => h.length)) return null
  if (!first.some((h) => h[h.length - 1] > 0)) return null
  const later = toHits(laterAttack).length ? toHits(laterAttack) : first
  const HP = Math.max(1, Math.floor(hp))
  // dist[s] = 累計傷害為 s（超過 HP 一律記為 HP）的機率
  let dist = new Float64Array(HP + 1)
  dist[0] = 1
  const step = (rolls) => {
    const next = new Float64Array(HP + 1)
    next[HP] = dist[HP]
    for (let s = 0; s < HP; s++) {
      const p = dist[s]
      if (!p) continue
      for (const r of rolls) next[Math.min(HP, s + r)] += p / rolls.length
    }
    dist = next
  }
  for (let n = 1; n <= maxHits; n++) {
    for (const h of n === 1 ? first : later) step(h)
    if (dist[HP] > 1e-12) return { hits: n, chance: Math.min(1, dist[HP]) }
  }
  return { hits: maxHits + 1, beyond: true }
}

/** 擊倒機率的顯示百分比：一位小數，未確定時限制在 0.1～99.9 */
export function formatKoPercent(chance) {
  return Math.max(Math.min(Math.round(chance * 1000), 999), 1) / 10
}
