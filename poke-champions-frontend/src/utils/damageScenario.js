/**
 * 一次完整的傷害計算情境：攻擊方、防禦方、招式、場地 → 每次命中的 16 段亂數與擊倒判定。
 *
 * 招式自身的規則（威力變化、屬性變化、物攻來源、連續攻擊、固定傷害…）都在這裡處理，
 * 再交給 damageCalc.js 的 calculateDamage 計算單次命中。
 * 頁面與 scripts/compare-damage-calc.mjs（和 Smogon 比對）共用這支，確保比對的是同一條路徑。
 */
import {
  calculateDamage, koChance, typeEffectiveness, applyTypeChangeAbility, effectiveDefAbility,
  abilityImmunity, stealthRockDamage, SPECIAL_VS_DEFENSE_MOVES, OTHER_ITEM,
} from './damageCalc.js'
import { MOVE_FLAGS, MOVE_HITS, MOVE_SELF_DROPS, hasMoveFlags } from '../data/moveFlags.js'

/** 招式額外條件（頁面顯示成開關）：威力 ×2 的條件 */
export const MOVE_CONDITIONS = {
  'payback': 'movesLast',
  'bolt-beak': 'movesFirst',
  'fishious-rend': 'movesFirst',
  'avalanche': 'hitThisTurn',
  'assurance': 'hitThisTurn',
  'temper-flare': 'lastMoveFailed',
  'stomping-tantrum': 'lastMoveFailed',
  'fickle-beam': 'fickleBeam',
  'lash-out': 'statsLowered',
}

/** 依防禦方體重決定威力 */
const WEIGHT_MOVES = ['low-kick', 'grass-knot']
/** 依攻擊方／防禦方體重比決定威力 */
const WEIGHT_RATIO_MOVES = ['heavy-slam', 'heat-crash']
/** 需要速度的招式 */
export const SPEED_MOVES = ['electro-ball', 'gyro-ball']
/** 需要攻擊方 HP 的招式 */
export const ATTACKER_HP_MOVES = ['eruption', 'water-spout', 'flail', 'reversal', 'final-gambit', 'endeavor']
/** 需要防禦方 HP 的招式 */
export const DEFENDER_HP_MOVES = ['hard-press', 'super-fang', 'endeavor']
/** 固定傷害招式 */
export const FIXED_DAMAGE_MOVES = ['seismic-toss', 'night-shade', 'super-fang', 'final-gambit', 'endeavor']
/** 會先打破壁的招式 */
const SCREEN_BREAKERS = ['brick-break', 'psychic-fangs', 'raging-bull']
/** ~皮膚系、濕潤之聲不改變屬性的招式 */
const NO_TYPE_CHANGE = ['weather-ball', 'terrain-pulse', 'struggle']

export function isWeightMove(slug) {
  return WEIGHT_MOVES.includes(slug) || WEIGHT_RATIO_MOVES.includes(slug)
}
export function usesWeightRatio(slug) {
  return WEIGHT_RATIO_MOVES.includes(slug)
}
/** 連續攻擊：回傳 { min, max, fixed }，不是連續攻擊則為 null */
export function moveHitRange(slug) {
  const h = MOVE_HITS[slug]
  if (h == null) return null
  return Array.isArray(h) ? { min: h[0], max: h[1], fixed: false } : { min: 1, max: h, fixed: true }
}
/** 預設命中次數：2～5 次的招式預設 3 次（連續攻擊特性為 5 次），固定次數則為全中 */
export function defaultHits(slug, atkAbility) {
  const r = moveHitRange(slug)
  if (!r) return 1
  if (r.fixed) return r.max
  return atkAbility === 'skill-link' ? r.max : 3
}

/** 體重（公斤）：重金屬 ×2、輕金屬 ×0.5 */
export function effectiveWeight(kg, ability) {
  let w = Number(kg) || 0
  if (ability === 'heavy-metal') w *= 2
  else if (ability === 'light-metal') w = Math.floor(w * 5) / 10
  return Math.max(0.1, w)
}

function curHpOf(maxHp, pct) {
  const p = Number(pct)
  if (!Number.isFinite(p) || p >= 100) return maxHp
  return Math.max(1, Math.min(maxHp, Math.floor((maxHp * p) / 100)))
}

function isGrounded(types, ability, item) {
  return !types.includes('flying') && ability !== 'levitate' && ability !== 'eelevate' && item !== 'air-balloon'
}

/** 防禦方是否持有道具（Mega 寶可夢一定持有 Mega 石） */
function holdsItem(side) {
  return !!side.item || !!side.isMega
}

/**
 * @param {object} sc
 * @param {number} [sc.level=50]
 * @param {boolean} sc.doubles
 * @param {object} sc.attacker { apiName, types, stats:{hp,atk,def,spa,spd,spe}, rank, ability, item, status,
 *   hpPct, isMega, crit, abilityOn, alliesFainted, boostCount, metronomeUses, weightKg }
 * @param {object} sc.defender { apiName, types, stats, rank, atkRank, ability, item, status, hpPct, isMega, weightKg }
 *   rank 為防禦方「被打的那項防禦」的等級；atkRank 只給欺詐用（目標的攻擊等級）
 * @param {object} sc.move     { slug, type, category: 'physical'|'special', power }
 * @param {object} [sc.options] { hits, moveCondition, rageFistHits, lastRespectsFainted, abilityCondition,
 *   spreadHitsMultiple, atkSpeed, defSpeed }
 * @param {object} sc.field    { weather, terrain, helpingHand, screen, friendGuard, stealthRock }
 */
export function calcScenario(sc, { firstTurnOnly = false } = {}) {
  const level = sc.level ?? 50
  const A = sc.attacker
  const Dp = sc.defender
  const mv = sc.move
  const o = sc.options || {}
  const f = sc.field || {}
  const slug = mv.slug
  const atkAb = A.ability || null
  const defAb = effectiveDefAbility(atkAb, Dp.ability || null)
  const megaSol = atkAb === 'mega-sol'
  const atkTypes = A.types || []
  const defTypes = Dp.types?.length ? Dp.types : ['normal']

  let flags = MOVE_FLAGS[slug] || ''
  const flagsKnown = hasMoveFlags(slug)

  /* ── 分類（物理／特殊） ── */
  let isPhysical = mv.category === 'physical'
  if (slug === 'shell-side-arm') {
    const phys = A.stats.atk / Dp.stats.def
    const spec = A.stats.spa / Dp.stats.spd
    if (phys > spec) { isPhysical = true; flags += 'c' }
  }
  const usesDefense = isPhysical || SPECIAL_VS_DEFENSE_MOVES.includes(slug)

  /* ── 招式屬性 ── */
  const atkGrounded = isGrounded(atkTypes, atkAb, A.item)
  const defGrounded = isGrounded(defTypes, defAb, Dp.item)
  let type = mv.type
  if (slug === 'weather-ball') {
    type = megaSol || f.weather === 'sun' ? 'fire' : f.weather === 'rain' ? 'water'
      : f.weather === 'sand' ? 'rock' : f.weather === 'snow' ? 'ice' : 'normal'
  } else if (slug === 'terrain-pulse' && atkGrounded && f.terrain) {
    type = { electric: 'electric', grassy: 'grass', misty: 'fairy', psychic: 'psychic' }[f.terrain] || type
  } else if (slug === 'aura-wheel') {
    type = String(A.apiName || '').includes('hangry') ? 'dark' : 'electric'
  } else if (slug === 'raging-bull') {
    const n = String(A.apiName || '')
    if (n.includes('combat')) type = 'fighting'
    else if (n.includes('blaze')) type = 'fire'
    else if (n.includes('aqua')) type = 'water'
  }
  let ateBoost = false
  if (!NO_TYPE_CHANGE.includes(slug)) {
    const r = applyTypeChangeAbility(type, atkAb, flags)
    type = r.type
    ateBoost = r.ateBoost
  }

  /* ── HP ── */
  const atkMaxHp = A.stats.hp
  const defMaxHp = Dp.stats.hp
  const atkCur = curHpOf(atkMaxHp, A.hpPct)
  const defCur = curHpOf(defMaxHp, Dp.hpPct)

  /* ── 屬性相剋與無效 ── */
  const typeMult = typeEffectiveness(type, defTypes, {
    scrappy: atkAb === 'scrappy', freezeDry: slug === 'freeze-dry', flyingPress: slug === 'flying-press',
  })
  const out = {
    moveType: type, isPhysical, usesDefense, typeMult, flags, flagsKnown,
    hp: defMaxHp, curHp: defCur, atkCurHp: atkCur,
  }
  const immuneResult = (reason) => ({ ...out, immune: true, immuneReason: reason, rolls: Array(16).fill(0), min: 0, max: 0, ko: null })
  if (!(typeMult > 0)) return immuneResult('type')
  if (slug === 'poltergeist' && !holdsItem(Dp)) return immuneResult('fail')
  if (slug === 'steel-roller' && !f.terrain) return immuneResult('fail')
  const abImm = abilityImmunity({ moveType: type, moveFlags: flags, defAbility: defAb, defItem: Dp.item })
  if (abImm) return immuneResult(abImm)
  if (flags.includes('q') && f.terrain === 'psychic' && defGrounded) return immuneResult('psychic-terrain')

  const srDmg = f.stealthRock ? stealthRockDamage(defMaxHp, defTypes) : 0
  const koHp = defCur - srDmg

  /* ── 連續攻擊次數 ── */
  const range = moveHitRange(slug)
  let nHits = range ? Math.max(range.min, Math.min(range.max, Math.trunc(o.hits || defaultHits(slug, atkAb)))) : 1
  if (slug === 'population-bomb' && atkAb !== 'skill-link' && o.hits) nHits = Math.max(1, Math.min(10, o.hits))
  const spreadMove = flags.includes('p') || (slug === 'expanding-force' && atkGrounded && f.terrain === 'psychic')
  const spread = !!sc.doubles && spreadMove && o.spreadHitsMultiple !== false
  const parentalBond = atkAb === 'parental-bond' && !range && !spread

  /* ── 固定傷害 ── */
  if (FIXED_DAMAGE_MOVES.includes(slug)) {
    let dmg = 0
    if (slug === 'seismic-toss' || slug === 'night-shade') dmg = level
    else if (slug === 'super-fang') dmg = Math.max(1, Math.floor(defCur / 2))
    else if (slug === 'final-gambit') dmg = atkCur
    else if (slug === 'endeavor') dmg = Math.max(0, defCur - atkCur)
    if (dmg <= 0) return immuneResult('fail')
    const hit = Array(16).fill(dmg)
    // 親子愛：捨命一擊用完自己就倒下，憤怒門牙第二擊依剩餘 HP 計算（這裡只算第一擊）
    const hits = parentalBond && (slug === 'seismic-toss' || slug === 'night-shade') ? [hit, hit] : [hit]
    const total = hits.reduce((s, h) => s + h[0], 0)
    return {
      ...out, fixed: true, hitRolls: hits, rolls: Array(16).fill(total), min: total, max: total,
      nHits: hits.length, srDmg, ko: firstTurnOnly ? null : koChance(hits, hits, koHp),
    }
  }

  /* ── 威力 ── */
  const baseP = Number(mv.power) || 0
  const cond = !!o.moveCondition
  const atkSpe = Number(o.atkSpeed ?? A.stats.spe) || 0
  const defSpe = Number(o.defSpeed ?? Dp.stats.spe) || 0
  const weightOf = (side, ab) => effectiveWeight(side.weightKg, ab)
  const powerForHit = (k) => {
    switch (slug) {
      case 'payback': case 'bolt-beak': case 'fishious-rend': case 'avalanche': case 'assurance':
      case 'temper-flare': case 'stomping-tantrum': case 'fickle-beam':
        return baseP * (cond ? 2 : 1)
      case 'electro-ball': {
        if (!defSpe) return 40
        const r = Math.floor(atkSpe / defSpe)
        return r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40
      }
      case 'gyro-ball':
        return atkSpe ? Math.min(150, Math.floor((25 * defSpe) / atkSpe) + 1) : 1
      case 'low-kick': case 'grass-knot': {
        const w = weightOf(Dp, defAb)
        return w >= 200 ? 120 : w >= 100 ? 100 : w >= 50 ? 80 : w >= 25 ? 60 : w >= 10 ? 40 : 20
      }
      case 'heavy-slam': case 'heat-crash': {
        const wr = weightOf(A, atkAb) / weightOf(Dp, defAb)
        return wr >= 5 ? 120 : wr >= 4 ? 100 : wr >= 3 ? 80 : wr >= 2 ? 60 : 40
      }
      case 'hex': case 'infernal-parade':
        return baseP * (Dp.status ? 2 : 1)
      case 'barb-barrage':
        return baseP * (Dp.status === 'poison' ? 2 : 1)
      case 'stored-power': case 'power-trip':
        return 20 + 20 * Math.max(0, Number(A.boostCount) || 0)
      case 'acrobatics':
        return baseP * (holdsItem(A) ? 1 : 2)
      case 'weather-ball':
        return baseP * (f.weather || megaSol ? 2 : 1)
      case 'terrain-pulse':
        return baseP * (atkGrounded && f.terrain ? 2 : 1)
      case 'rising-voltage':
        return baseP * (defGrounded && f.terrain === 'electric' ? 2 : 1)
      case 'eruption': case 'water-spout':
        return Math.max(1, Math.floor((150 * atkCur) / atkMaxHp))
      case 'flail': case 'reversal': {
        const p = Math.floor((48 * atkCur) / atkMaxHp)
        return p <= 1 ? 200 : p <= 4 ? 150 : p <= 9 ? 100 : p <= 16 ? 80 : p <= 32 ? 40 : 20
      }
      case 'triple-axel':
        return (k + 1) * 20
      case 'hard-press': {
        const b = 100 * Math.floor((defCur * 4096) / defMaxHp)
        return Math.floor(Math.floor((100 * b + 2048 - 1) / 4096) / 100) || 1
      }
      case 'rage-fist':
        return Math.min(350, 50 + 50 * Math.max(0, Number(o.rageFistHits) || 0))
      case 'last-respects':
        return Math.min(baseP * (1 + Math.max(0, Number(o.lastRespectsFainted) || 0)), 5050)
      default:
        return baseP
    }
  }

  /* ── 招式自身的威力修正（遊戲內只會套用其中一個） ── */
  const moveBpMods = []
  if ((slug === 'facade' && ['burn', 'paralyze', 'poison'].includes(A.status)) ||
      (slug === 'venoshock' && Dp.status === 'poison') ||
      (slug === 'lash-out' && cond)) moveBpMods.push(8192)
  else if (slug === 'expanding-force' && atkGrounded && f.terrain === 'psychic') moveBpMods.push(6144)
  else if ((slug === 'knock-off' && Dp.item && !Dp.isMega) ||
           (slug === 'misty-explosion' && atkGrounded && f.terrain === 'misty')) moveBpMods.push(6144)
  else if ((slug === 'solar-beam' || slug === 'solar-blade') && ['rain', 'sand', 'snow'].includes(f.weather) && !megaSol) moveBpMods.push(2048)

  /* ── 能力值來源 ── */
  let attack
  if (slug === 'body-press') attack = A.stats.def
  else if (slug === 'foul-play') attack = Dp.stats.atk
  else attack = isPhysical ? A.stats.atk : A.stats.spa
  const defense = usesDefense ? Dp.stats.def : Dp.stats.spd
  // 欺詐用目標的攻擊與攻擊等級
  let atkRank = slug === 'foul-play' ? Number(Dp.atkRank) || 0 : Number(A.rank) || 0
  if (slug === 'meteor-beam' || slug === 'electro-shot') atkRank = Math.min(6, atkRank + (atkAb === 'contrary' ? -1 : 1))

  const crit = !!A.crit || flags.includes('k') || (atkAb === 'merciless' && Dp.status === 'poison')
  const isStab = atkTypes.includes(type) || atkAb === 'protean' || atkAb === 'libero'

  const baseInput = {
    level, attack, defense, moveType: type, moveSlug: slug, moveFlags: flags,
    typeMult, isStab, isPhysical, usesDefense,
    atkAbility: atkAb,
    abilityConditionMet: flagsKnown ? undefined : (o.abilityCondition ?? true),
    ateBoost, defAbility: Dp.ability || null, atkItem: A.item || null, defItem: Dp.item || null,
    atkRank, defRank: Number(Dp.rank) || 0, crit,
    atkStatus: A.status || null, defStatus: Dp.status || null,
    atkPinch: atkCur <= atkMaxHp / 3,
    abilityOn: !!A.abilityOn, alliesFainted: Number(A.alliesFainted) || 0,
    metronomeUses: Number(A.metronomeUses) || 0,
    isPikachu: String(A.apiName || '').startsWith('pikachu'),
    moveBpMods, ignoreScreens: SCREEN_BREAKERS.includes(slug),
    weather: f.weather || null, terrain: f.terrain || null, screen: f.screen || null,
    doubleScreen: !!sc.doubles, spread,
    helpingHand: !!sc.doubles && !!f.helpingHand,
    friendGuard: !!sc.doubles && !!f.friendGuard,
    defenderFullHp: defCur === defMaxHp && !f.stealthRock,
    attackerGrounded: atkGrounded, defenderGrounded: defGrounded,
    defenderTypes: defTypes,
  }
  const hitAt = (k, consumed) => calculateDamage({
    ...baseInput, power: powerForHit(k), hitIndex: consumed ? k + 1 : k,
  })
  // 親子愛第二擊：第一擊造成的能力變化（增強拳 +1、過熱 −2…）已生效
  let childRank = atkRank
  if (slug === 'power-up-punch') childRank = Math.min(6, atkRank + 1)
  else if (MOVE_SELF_DROPS[slug] && atkAb !== 'unaware') childRank = Math.max(-6, atkRank - MOVE_SELF_DROPS[slug])
  const childAt = (consumed) => calculateDamage({
    ...baseInput, atkRank: childRank, power: powerForHit(0), hitIndex: 1, parentalChild: true,
    defenderFullHp: consumed ? false : baseInput.defenderFullHp,
  })

  const first = []
  const later = []
  for (let k = 0; k < nHits; k++) {
    const r1 = hitAt(k, false)
    if (!r1) return null
    first.push(r1)
    if (!firstTurnOnly) later.push(hitAt(k, true))
  }
  if (parentalBond) {
    first.push(childAt(false))
    if (!firstTurnOnly) later.push(childAt(true))
  }
  const head = first[0]
  const hitRolls = first.map((r) => r.rolls)
  const rolls = Array.from({ length: 16 }, (_, i) => hitRolls.reduce((s, h) => s + h[i], 0))
  const ko = !firstTurnOnly && koHp > 0 ? koChance(hitRolls, later.map((r) => r.rolls), koHp) : null
  return {
    ...out,
    ...head,
    typeMult,
    hitRolls,
    rolls,
    min: rolls[0],
    max: rolls[15],
    nHits: first.length,
    parentalBond,
    spread,
    srDmg,
    ko,
    berryActivated: first.some((r) => r.berryActivated),
    laterChanges: later.some((r, i) => r.rolls.some((v, j) => v !== first[i].rolls[j])),
    defAbilityIgnored: !!Dp.ability && !defAb,
    knockOffBoost: slug === 'knock-off' && moveBpMods.length > 0,
  }
}

export { OTHER_ITEM }
