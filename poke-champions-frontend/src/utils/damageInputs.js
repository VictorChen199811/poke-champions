import { speciesWeight } from '../data/speciesWeights.js'
import { FIXED_POWERLESS } from './moveTraits.js'
import { formatKoPercent } from './damageCalc.js'
import { calcScenario } from './damageScenario.js'

export function moveTypeName(m) {
  const tp = m?.type
  if (!tp) return ''
  return typeof tp === 'string' ? tp.toLowerCase() : String(tp.name || '').toLowerCase()
}
export function moveSlug(m) {
  return String(m?.name || m?.apiName || '').toLowerCase()
}
export function isMega(p) {
  return !!(p && (p.mega || p.isMega))
}
export function isPhysicalMove(m) {
  return String(m?.category || 'PHYSICAL').toUpperCase() === 'PHYSICAL'
}

export function normalizeTypesFromPokemon(p) {
  if (!p) return []
  if (Array.isArray(p.types) && p.types.length && typeof p.types[0] === 'string')
    return p.types.map((x) => String(x).toLowerCase()).filter(Boolean)
  const info = p.typesInfo
  if (Array.isArray(info))
    return info.map((x) => (typeof x === 'string' ? x : x?.type?.name || x?.name || ''))
      .map((x) => String(x).toLowerCase()).filter(Boolean)
  return []
}

function natureMultiplier(box, key) {
  const v = box.natureBoost[key] || 0
  if (v === 1) return 1.1
  if (v === -1) return 0.9
  return 1
}

export function computeStat(box, key) {
  const { pokemon, statPoints } = box
  if (!pokemon) return 0
  const base = Number(pokemon[key] ?? 0)
  if (key === 'hp') return base + 75 + (statPoints.hp || 0)
  return Math.floor((base + 20 + (statPoints[key] || 0)) * natureMultiplier(box, key))
}

export function speedOf(box) {
  const s = computeStat(box, 'speed')
  return box.status === 'paralyze' ? Math.floor(s / 2) : s
}
export function statsOf(box) {
  return {
    hp: computeStat(box, 'hp'),
    atk: computeStat(box, 'attack'),
    def: computeStat(box, 'defense'),
    spa: computeStat(box, 'specialAttack'),
    spd: computeStat(box, 'specialDefense'),
    spe: speedOf(box),
  }
}
/** 組出一個招式的計算情境；opts 為招式專屬選項（比較表的其他招式用預設值） */
export function makeDamageScenario(attacker, defender, field, m, opts = {}, extra = {}) {
  const ap = attacker.pokemon
  const dp = defender.pokemon
  if (!m || !ap || !dp) return null
  const slug = moveSlug(m)
  const type = moveTypeName(m)
  if (!type) return null
  const power = Number(m.power)
  if ((!Number.isFinite(power) || power < 1) && !FIXED_POWERLESS.includes(slug)) return null
  return {
    level: 50,
    doubles: field.format === 'doubles',
    attacker: {
      apiName: ap.apiName,
      types: attacker.types.length ? attacker.types : normalizeTypesFromPokemon(ap),
      stats: statsOf(attacker),
      rank: attacker.rank,
      ability: attacker.ability,
      item: isMega(ap) ? null : attacker.item,
      isMega: isMega(ap),
      status: attacker.status,
      hpPct: attacker.hpPct,
      crit: attacker.crit,
      abilityOn: attacker.abilityOn,
      alliesFainted: attacker.alliesFainted,
      boostCount: attacker.boostCount,
      metronomeUses: attacker.metronomeUses,
      weightKg: opts.atkWeight ?? speciesWeight(ap.apiName) ?? 0,
    },
    defender: {
      apiName: dp.apiName,
      types: defender.types.length ? defender.types : normalizeTypesFromPokemon(dp),
      stats: statsOf(defender),
      rank: defender.rank,
      atkRank: defender.atkRank,
      ability: defender.ability,
      item: isMega(dp) ? null : defender.item,
      isMega: isMega(dp),
      status: defender.status,
      hpPct: defender.hpPct,
      weightKg: opts.defWeight ?? speciesWeight(dp.apiName) ?? 0,
    },
    move: { slug, type, category: isPhysicalMove(m) ? 'physical' : 'special', power: Number.isFinite(power) ? power : 0 },
    options: {
      hits: opts.hits,
      moveCondition: opts.moveCondition,
      rageFistHits: opts.rageFistHits,
      lastRespectsFainted: extra.lastRespects ?? 0,
      abilityCondition: extra.abilityCondition ?? true,
      spreadHitsMultiple: extra.spreadHitsMultiple ?? true,
      atkSpeed: opts.atkSpeed ?? undefined,
      defSpeed: opts.defSpeed ?? undefined,
    },
    field: {
      weather: field.weather,
      terrain: field.terrain,
      helpingHand: field.sides.attacker.helpingHand,
      screen: field.sides.defender.screen,
      friendGuard: field.sides.defender.friendGuard,
      stealthRock: field.sides.defender.stealthRock,
    },
  }
}

export function withPercent(r) {
  if (!r) return null
  const hp = r.hp
  const pct = (v) => (hp > 0 ? Math.round((v / hp) * 1000) / 10 : 0)
  return {
    ...r,
    pctMin: pct(r.min),
    pctMax: pct(r.max),
    srPct: r.srDmg ? pct(r.srDmg) : null,
  }
}

export function describeKo(r, t) {
  const ko = r?.ko
  if (!ko) return null
  const sr = r.srDmg ? t('damageCalc.koAfterStealthRock') : ''
  if (ko.beyond) return { level: 'none', text: t('damageCalc.koBeyond', { n: ko.hits }) + sr }
  if (ko.chance >= 1) return { level: 'sure', text: t('damageCalc.koGuaranteed', { n: ko.hits }) + sr }
  return {
    level: 'chance',
    text: t('damageCalc.koChance', { n: ko.hits, pct: formatKoPercent(ko.chance) }) + sr,
  }
}

export function hpBeforeHit(result) {
  return Math.max(0, result.curHp - (result.srDmg || 0))
}

// Recalculate through the engine: a critical hit can bypass ranks and screens.
// Forced and prevented critical hits produce just one attainable outcome.
export function damageVariants(scenario, result) {
  if (result.immune || result.fixed) return [result]
  const other = withPercent(calcScenario({
    ...scenario, attacker: { ...scenario.attacker, crit: !scenario.attacker.crit },
  }))
  if (!other || other.crit === result.crit) return [result]
  return result.crit ? [other, result] : [result, other]
}
