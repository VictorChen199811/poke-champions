/**
 * Lv.50 冠軍賽傷害計算核心。
 *
 * 依遊戲實際順序逐步取整（與 Pokémon Showdown 的實作一致）：
 *   威力修正 → 攻擊／防禦能力值修正 → 基礎傷害
 *   → 全體技 → 天候 → 擊中要害 → 亂數（16 段）→ STAB → 屬性 → 燒傷 → 最終修正
 * 所有倍率都以 4096 為基準，套用時五捨六入。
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

/* ═══ 攻擊方特性 ═══ */

export const ATK_ABILITIES = [
  { id: 'hugePower',    statMod: 8192, physical: true, label: 'atkAbilityHugePower' },
  { id: 'adaptability', stab: 8192,                    label: 'atkAbilityAdaptability' },
  /** 變換自如：招式屬性視為本系（由頁面把 isStab 設為成立） */
  { id: 'protean',                                     label: 'atkAbilityProtean' },
  { id: 'technician',   powerMod: 6144, maxPower: 60,  label: 'atkAbilityTechnician' },
  /** 硬爪只對接觸類招式有效；招式資料尚無接觸旗標，由使用者確認 */
  { id: 'toughClaws',   powerMod: 5325, condition: 'contact',   label: 'atkAbilityToughClaws' },
  /** 強行只對帶追加效果的招式有效；招式資料尚無此旗標，由使用者確認 */
  { id: 'sheerForce',   powerMod: 5325, condition: 'secondary', label: 'atkAbilitySheerForce' },
  /** ~皮膚系：一般屬性招式改成指定屬性，威力 ×1.2 */
  { id: 'pixilate',     ate: 'fairy',    label: 'atkAbilityPixilate' },
  { id: 'refrigerate',  ate: 'ice',      label: 'atkAbilityRefrigerate' },
  { id: 'aerilate',     ate: 'flying',   label: 'atkAbilityAerilate' },
  { id: 'dragonize',    ate: 'dragon',   label: 'atkAbilityDragonize' },
]

const ATE_POWER_MOD = 4915

export function findAtkAbility(id) {
  return ATK_ABILITIES.find((a) => a.id === id) || null
}

/**
 * ~皮膚系特性的屬性轉換：只有一般屬性招式會被改成該屬性並獲得 ×1.2。
 * @returns {{ type: string, ateBoost: boolean }}
 */
export function applyTypeChangeAbility(moveType, atkAbility) {
  const def = findAtkAbility(atkAbility)
  if (def?.ate && moveType === 'normal') return { type: def.ate, ateBoost: true }
  return { type: moveType, ateBoost: false }
}

/* ═══ 防禦方特性 ═══ */

export const DEF_ABILITIES = [
  { id: 'multiscale',  label: 'defAbilityMultiscale' },
  { id: 'furCoat',     label: 'defAbilityFurCoat' },
  { id: 'solidRock',   label: 'defAbilitySolidRock' },
  { id: 'thickFat',    label: 'defAbilityThickFat' },
  /** 飄浮：地面招式無效，也不受場地影響 */
  { id: 'levitate',    label: 'defAbilityLevitate' },
  /** 熟成：半減果效果加倍（×0.25） */
  { id: 'ripen',       label: 'defAbilityRipen' },
]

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

/* ═══ 攻擊方道具 ═══ */

/**
 * 選單只列冠軍賽可用的道具與特性（依 Smogon 冠軍賽資料）。
 * 講究頭帶、講究眼鏡、突擊背心、進化奇石、電氣皮膚、冰鱗粉不在冠軍賽，
 * 已從選單移除；calculateDamage 仍保留它們的計算，日後開放時加回選單即可。
 */
/** 屬性強化道具：該屬性招式威力 ×1.2。id 即道具 slug，用來對應道具圖鑑名稱與圖示。 */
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

export const ATK_ITEMS = [
  { id: 'lifeOrb',     label: 'itemLifeOrb' },
  { id: 'expertBelt',  label: 'itemExpertBelt' },
  ...TYPE_BOOST_ITEMS.map((i) => ({ id: i.id, boostType: i.type })),
]

/** 屬性強化道具是否加成（招式屬性為轉換後的最終屬性） */
export function typeBoostItemActivates(atkItem, moveType) {
  return TYPE_BOOST_ITEMS.some((i) => i.id === atkItem && i.type === moveType)
}

/* ═══ 防禦方道具 ═══ */

/**
 * 半減果：受到該屬性「效果絕佳」的招式時傷害 ×0.5；燈漿果則是所有一般屬性招式都 ×0.5。
 * id 即道具 slug，用來對應道具圖鑑名稱與圖示。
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

export const DEF_ITEMS = RESIST_BERRIES.map((b) => ({ id: b.id, berryType: b.type }))

/** 半減果是否發動（招式屬性為轉換後的最終屬性） */
export function resistBerryActivates(defItem, moveType, typeMult) {
  const berry = RESIST_BERRIES.find((b) => b.id === defItem)
  if (!berry || berry.type !== moveType) return false
  return typeMult > 1 || moveType === 'normal'
}

/* ═══ 狀態異常 ═══ */

/** 攻擊方目前只有燒傷會影響傷害（毅力、硬撐尚未支援） */
export const ATTACKER_STATUS_CONDITIONS = [
  { id: 'burn',     label: 'statusBurn' },
]

/** 防禦方的異常狀態（影響禍不單行等招式威力） */
export const STATUS_CONDITIONS = [
  { id: 'burn',     label: 'statusBurn' },
  { id: 'poison',   label: 'statusPoison' },
  { id: 'paralyze', label: 'statusParalyze' },
  { id: 'sleep',    label: 'statusSleep' },
  { id: 'freeze',   label: 'statusFreeze' },
]

/* ═══ 隱形岩 ═══ */

const SR_EFF = {
  normal: 1, fire: 2, water: 1, electric: 1, grass: 1,
  ice: 2, fighting: 0.5, poison: 1, ground: 0.5, flying: 2,
  psychic: 1, bug: 2, rock: 1, ghost: 1, dragon: 1,
  dark: 1, steel: 0.5, fairy: 1,
}

export function stealthRockDamage(hp, defenderTypes) {
  let mult = 1
  for (const t of defenderTypes) {
    mult *= (SR_EFF[t] ?? 1)
  }
  return Math.max(1, Math.floor(hp * mult / 8))
}

/* ═══ 主計算 ═══ */

/**
 * 計算一次攻擊的 16 段亂數傷害。
 *
 * @param {object} p
 * @param {number} p.power      招式威力（已含禍不單行、掃墓等招式自身的威力變化）
 * @param {number} p.attack     攻擊方使用的能力值（含性格、能力點數，不含等級與道具特性）
 * @param {number} p.defense    防禦方對應的能力值（同上）
 * @param {string} p.moveType   最終招式屬性（已含氣象球、~皮膚系轉換）
 * @param {number} p.typeMult   最終屬性相剋倍率（0、0.25 … 4）
 * @param {boolean} p.isStab
 * @param {boolean} p.isPhysical 招式是否為物理招式（決定燒傷、壁、道具）
 * @param {boolean} p.usesDefense 是否打物防（物理招式，或精神衝擊類）
 * @param {boolean} p.doubleScreen 雙打時壁為 ×2/3
 * @param {boolean} p.spread    全體技命中 2 個以上目標（×0.75）
 * @param {boolean} p.helpingHand 攻擊方受到同伴的幫助（威力 ×1.5）
 * @param {boolean} p.friendGuard 防禦方同伴有友情防守（×0.75）
 * @param {boolean} p.defenderFullHp 防禦方是否滿 HP（多重鱗片的條件）
 * @returns {{ rolls: number[], min: number, max: number, immune?: boolean,
 *             base: number, power: number, A: number, D: number, stab: number }}
 */
export function calculateDamage({
  level = 50,
  power,
  attack,
  defense,
  moveType = '',
  moveSlug = '',
  typeMult = 1,
  isStab = false,
  isPhysical = true,
  usesDefense = isPhysical,
  atkAbility = null,
  abilityConditionMet = true,
  ateBoost = false,
  defAbility = null,
  atkItem = null,
  defItem = null,
  atkRank = 0,
  defRank = 0,
  crit = false,
  burned = false,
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

  const atkDef = findAtkAbility(atkAbility)
  const stabMod = isStab ? (atkDef?.stab || 6144) : 4096
  const stab = stabMod / 4096

  const immune = !(typeMult > 0) || (defAbility === 'levitate' && moveType === 'ground')

  /* ── 威力修正（串接順序與 Smogon 冠軍賽規則一致：幫助 → 場地 → 特性 → ~皮膚 → 道具） ── */
  const powerMods = []
  if (helpingHand) powerMods.push(6144)
  if (terrain) {
    const tr = TERRAINS.find((x) => x.id === terrain)
    if (tr?.boostType && tr.boostType === moveType && attackerGrounded) powerMods.push(5325)
    if (terrain === 'misty' && moveType === 'dragon' && defenderGrounded) powerMods.push(2048)
    if (terrain === 'grassy' && GRASSY_HALVED_MOVES.includes(moveSlug) && defenderGrounded) powerMods.push(2048)
  }
  if (atkDef?.powerMod) {
    const okPower = !atkDef.maxPower || P <= atkDef.maxPower
    const okCond = !atkDef.condition || abilityConditionMet
    if (okPower && okCond) powerMods.push(atkDef.powerMod)
  }
  if (ateBoost) powerMods.push(ATE_POWER_MOD)
  const typeBoostActivated = typeBoostItemActivates(atkItem, moveType)
  if (typeBoostActivated) powerMods.push(4915)
  const bp = Math.max(1, applyMod(P, chainMods(powerMods)))

  /* ── 攻擊能力值 ── */
  let atkRankEff = Number(atkRank) || 0
  if (crit && atkRankEff < 0) atkRankEff = 0
  let A = applyRank(Number(attack) || 0, atkRankEff)
  const atkMods = []
  if (atkDef?.statMod && (!atkDef.physical || isPhysical)) atkMods.push(atkDef.statMod)
  if (atkItem === 'choiceBand' && isPhysical) atkMods.push(6144)
  if (atkItem === 'choiceSpecs' && !isPhysical) atkMods.push(6144)
  if (defAbility === 'thickFat' && (moveType === 'fire' || moveType === 'ice')) atkMods.push(2048)
  A = Math.max(1, applyMod(A, chainMods(atkMods)))

  /* ── 防禦能力值 ── */
  let defRankEff = Number(defRank) || 0
  if (crit && defRankEff > 0) defRankEff = 0
  let D = applyRank(Number(defense) || 0, defRankEff)
  const defMods = []
  if (defItem === 'eviolite') defMods.push(6144)
  if (defItem === 'assaultVest' && !usesDefense) defMods.push(6144)
  if (defAbility === 'furCoat' && usesDefense) defMods.push(8192)
  if (weather === 'sand' && !usesDefense && defenderTypes.includes('rock')) defMods.push(6144)
  if (weather === 'snow' && usesDefense && defenderTypes.includes('ice')) defMods.push(6144)
  D = Math.max(1, applyMod(D, chainMods(defMods)))

  /* ── 基礎傷害 ── */
  const L = Number(level) || 50
  let base = Math.floor(Math.floor(Math.floor((Math.floor((2 * L) / 5 + 2) * bp * A) / D) / 50)) + 2

  const meta = { base, power: bp, A, D, stab }
  if (immune) {
    return { ...meta, rolls: Array(16).fill(0), min: 0, max: 0, immune: true }
  }

  if (spread) base = applyMod(base, 3072)
  if (weather === 'sun') {
    if (moveType === 'fire') base = applyMod(base, 6144)
    else if (moveType === 'water') base = applyMod(base, 2048)
  } else if (weather === 'rain') {
    if (moveType === 'water') base = applyMod(base, 6144)
    else if (moveType === 'fire') base = applyMod(base, 2048)
  }
  if (crit) base = Math.floor(base * 1.5)

  /* ── 最終修正（壁、特性、道具） ── */
  const finalMods = []
  let screenApplied = false
  if (screen && !crit) {
    const sc = SCREENS.find((s) => s.id === screen)
    if (sc && !(sc.physical && !isPhysical) && !(sc.special && isPhysical)) {
      finalMods.push(doubleScreen ? 2732 : 2048)
      screenApplied = true
    }
  }
  // 多重鱗片只在滿 HP 時有效（入場被隱形岩扣血就不會發動）
  if (defAbility === 'multiscale' && defenderFullHp) finalMods.push(2048)
  if (defAbility === 'iceScales' && !isPhysical) finalMods.push(2048)
  if (defAbility === 'solidRock' && typeMult > 1) finalMods.push(3072)
  if (friendGuard) finalMods.push(3072)
  if (atkItem === 'expertBelt' && typeMult > 1) finalMods.push(4915)
  if (atkItem === 'lifeOrb') finalMods.push(5324)
  const berryActivated = resistBerryActivates(defItem, moveType, typeMult)
  if (berryActivated) finalMods.push(defAbility === 'ripen' ? 1024 : 2048)
  const finalMod = chainMods(finalMods)

  const rolls = []
  for (let r = 85; r <= 100; r++) {
    let d = Math.floor((base * r) / 100)
    d = applyMod(d, stabMod)
    d = Math.floor(d * typeMult)
    if (burned && isPhysical) d = applyMod(d, 2048)
    d = applyMod(d, finalMod)
    rolls.push(Math.max(1, d))
  }
  return { ...meta, rolls, min: rolls[0], max: rolls[15], berryActivated, typeBoostActivated, screenApplied }
}

/* ═══ 擊倒判定 ═══ */

/**
 * 依 16 段亂數（每段機率相同）計算最少幾擊能擊倒，以及該擊數的擊倒機率。
 *
 * @param {number[]} firstRolls 第一擊的 16 段亂數
 * @param {number[]} laterRolls 第二擊之後的 16 段亂數（半減果吃掉、多重鱗片失效後可能不同）
 * @param {number} hp 防禦方剩餘 HP（已扣除隱形岩等入場傷害）
 * @param {number} [maxHits=4] 精確計算的最大擊數
 * @returns {{ hits: number, chance: number } | { hits: number, beyond: true } | null}
 *   chance 為 0～1；beyond 表示 maxHits 擊內不可能擊倒（hits 為 maxHits + 1）
 */
export function koChance(firstRolls, laterRolls, hp, maxHits = 4) {
  if (!Array.isArray(firstRolls) || !firstRolls.length) return null
  if (!(firstRolls[firstRolls.length - 1] > 0)) return null
  const HP = Math.max(1, Math.floor(hp))
  // dist[s] = 累計傷害為 s（超過 HP 一律記為 HP）的機率
  let dist = new Float64Array(HP + 1)
  for (const r of firstRolls) dist[Math.min(HP, r)] += 1 / firstRolls.length
  const later = laterRolls && laterRolls.length ? laterRolls : firstRolls
  for (let n = 1; n <= maxHits; n++) {
    if (dist[HP] > 1e-12) return { hits: n, chance: Math.min(1, dist[HP]) }
    if (n === maxHits) break
    const next = new Float64Array(HP + 1)
    for (let s = 0; s < HP; s++) {
      const p = dist[s]
      if (!p) continue
      for (const r of later) next[Math.min(HP, s + r)] += p / later.length
    }
    dist = next
  }
  return { hits: maxHits + 1, beyond: true }
}

/** 擊倒機率的顯示百分比：一位小數，未確定時限制在 0.1～99.9 */
export function formatKoPercent(chance) {
  return Math.max(Math.min(Math.round(chance * 1000), 999), 1) / 10
}
