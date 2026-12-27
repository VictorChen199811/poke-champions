import { calcStat, MAX_PER, STAT_KEYS, TOTAL_EV } from '../composables/useTeamStore'
import { calcSpreadSpeed } from './speedTiersCalc'
import { battleSpeed, damageCheck, movesFirst } from './goalChecks'
import { statsOf } from './damageInputs'
import { quickProfile, readSpread } from './quickDamage'
import { getNatureMultiplier } from '../constants/pokemonNatures'
import { NB_ORDER, SP_ORDER } from './damageShare'

export function speedBuild(pokemon, { sps, nature }) {
  return {
    p: pokemon.apiName, sp: [0, 0, 0, 0, 0, sps], n: [0, 0, 0, 0, nature - 10],
  }
}

export function rivalSpeed(pokemon, build) {
  return calcSpreadSpeed(pokemon.speed, { sps: build.sp[5], nature: 10 + build.n[4] })
}

// MetaRoll reports separate distributions for points and natures.
export function commonRivalProfile(pokemon, roll) {
  const spread = readSpread(roll)
  const build = spread ? {
    p: pokemon.apiName,
    sp: SP_ORDER.map(k => spread.statPoints[k]),
    n: NB_ORDER.map(k => Math.sign(getNatureMultiplier(spread.nature, k) - 1)),
  } : speedBuild(pokemon, { sps: 0, nature: 10 })
  return { build, nature: spread?.nature, speed: rivalSpeed(pokemon, build) }
}

// Find a strict threshold, including rounding plateaus. Never move points from another stat.
export function speedPlan(member, pokemon, target, rules) {
  const { reverse, myRank, myMult, foeRank, foeMult } = rules
  const points = member.statPoints
  const other = STAT_KEYS.filter(k => k !== 'speed').reduce((sum, k) => sum + Number(points[k] || 0), 0)
  const cap = Math.min(MAX_PER, TOTAL_EV - other)
  const foe = battleSpeed(target, foeRank, foeMult)
  const at = speed => battleSpeed(calcStat(pokemon, 'speed', { speed }, member.nature), myRank, myMult)
  const wins = value => movesFirst(value, foe, reverse)
  const current = at(points.speed)
  // Trick Room wants the highest allocations that still act first.
  let best = null
  for (let i = 0; i <= MAX_PER; i++) {
    const n = reverse ? MAX_PER - i : i
    if (wins(at(n))) { best = n; break }
  }
  if (reverse && best !== null) best = Math.min(points.speed, best)
  return {
    foe, current, pass: wins(current), best, cap,
    shortage: best === null ? 0 : Math.max(0, best - cap),
    projected: at(best ?? (reverse ? 0 : MAX_PER)),
  }
}

export function liveProfile(member, pokemon, side) {
  const { box } = quickProfile({ pokemon, team: member, side, megaAbility: member.ability })
  if (!box.types.length) box.types = member.types || []
  return box
}

// Keep battle conditions and the opponent fixed. Recompute the team side for each edit.
function damageSetup(goal, member, pokemon) {
  const attack = goal.kind === 'ko'
  const side = attack ? 'attacker' : 'defender'
  const sc = goal.scenario
  if (!sc?.[side] || pokemon.apiName !== sc[side].apiName) return null
  const box = liveProfile(member, pokemon, side)
  const own = {
    ...sc[side], stats: statsOf({ ...box, status: sc[side].status }),
    ability: box.ability, item: box.item,
    types: box.types.length ? box.types : sc[side].types,
  }
  const options = { ...sc.options, [attack ? 'atkSpeed' : 'defSpeed']: undefined }
  const missing = attack && !box.teamMoves.includes(sc.move.slug)
  return { scenario: { ...sc, [side]: own, options }, missing }
}

export function checkDamage(goal, member, pokemon) {
  const prepared = damageSetup(goal, member, pokemon)
  return prepared && damageCheck(goal.kind, prepared.scenario, prepared.missing)
}

export function evaluateGoal(goal, member, pokemon) {
  if (goal.kind !== 'speed') return checkDamage(goal, member, pokemon)
  return goal.targetSpeed != null ? speedPlan(member, pokemon, goal.targetSpeed, goal.rules) : null
}

// Resolve the current form, moves, nature, ability and item on the main thread.
// Only numeric stat tables and the selected matchups are sent to the worker.
export function optimizationInput(member, pokemon, goals, locks = []) {
  const current = {}
  const stats = {}
  for (const k of STAT_KEYS) {
    current[k] = member.statPoints[k] || 0
    stats[k] = Array.from({ length: MAX_PER + 1 }, (_, n) => calcStat(pokemon, k, { [k]: n }, member.nature))
  }
  const checks = goals.map(g => {
    if (g.kind === 'speed') return { id: g.id, kind: g.kind, targetSpeed: g.targetSpeed, rules: g.rules }
    return { id: g.id, kind: g.kind, ...damageSetup(g, member, pokemon) }
  })
  return { current, stats, checks, locks, budget: TOTAL_EV }
}
