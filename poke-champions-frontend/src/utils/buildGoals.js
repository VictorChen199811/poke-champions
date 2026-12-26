import { calcStat, MAX_PER, STAT_KEYS, TOTAL_EV } from '../composables/useTeamStore'
import { applySpeedBoost, calcSpreadSpeed } from './speedTiersCalc'
import { calcScenario } from './damageScenario'
import { statsOf, withPercent } from './damageInputs'
import { quickProfile } from './quickDamage'

export function speedBuild(pokemon, { sps, nature }) {
  return {
    p: pokemon.apiName, sp: [0, 0, 0, 0, 0, sps], n: [0, 0, 0, 0, nature - 10],
  }
}

export function rivalSpeed(pokemon, build) {
  return calcSpreadSpeed(pokemon.speed, { sps: build.sp[5], nature: 10 + build.n[4] })
}

function modified(speed, rank, multiplier) {
  return Math.floor(applySpeedBoost(speed, rank) * multiplier)
}

// Find a strict threshold, including rounding plateaus. Never move points from another stat.
export function speedPlan(member, pokemon, target, rules) {
  const { reverse, myRank, myMult, foeRank, foeMult } = rules
  const points = member.statPoints
  const other = STAT_KEYS.filter(k => k !== 'speed').reduce((sum, k) => sum + Number(points[k] || 0), 0)
  const cap = Math.min(MAX_PER, TOTAL_EV - other)
  const foe = modified(target, foeRank, foeMult)
  const at = speed => modified(calcStat(pokemon, 'speed', { speed }, member.nature), myRank, myMult)
  const wins = value => reverse ? value < foe : value > foe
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
export function checkDamage(goal, member, pokemon) {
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
  const r = withPercent(calcScenario({ ...sc, [side]: own, options }))
  if (!r) return null
  const missing = attack && !box.teamMoves.includes(sc.move.slug)
  const hp = r.curHp - (r.srDmg || 0)
  const pass = !missing && hp > 0 && (attack ? !r.immune && r.min >= hp : r.max < hp)
  return { pass, missing, range: r.pctMin + '–' + r.pctMax + '%' }
}
