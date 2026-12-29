import { HITS_ALLY, TERRAIN_SETTERS, WEATHER_SETTERS, slugOf } from '../battleMatchup'
import { checkDuel, rollsFor, speedFor } from '../duelAnalysis'
import { moveDrawbacks } from '../moveTraits'
import { grounded } from '../doublesEffects'
import { isSupport, priority, spreadMove } from '../doublesTurn'
import { forecast, recommendOrders, reserveGroups, startSequence } from '../doublesBattle'
import { outcome } from '../tacticAdvice'

const conditional = new Set(['sucker-punch', 'thunderclap', 'focus-punch', 'shell-trap', 'dream-eater',
  'last-resort', 'belch', 'counter', 'mirror-coat', 'metal-burst', 'upper-hand'])
function usable(p, move, field, spent = false) {
  if (!move || conditional.has(slugOf(move))) return false
  if (isSupport(move) && p.box.item === 'assault-vest') return false
  return !moveDrawbacks(slugOf(move), { ...field, ability: p.box.ability, item: p.box.item })
    .some(d => ['charge', 'selfFaint'].includes(d.key) || (spent && d.key === 'firstTurn'))
}
const range = hit => ({ move: hit.move, min: hit.result.pctMin, max: hit.result.pctMax })

export function singleOpening(own, { lead: [i], back }, foe) {
  const p = own[i]
  const allowed = (attacker, move, field, defender) => {
    if (!usable(attacker, move, field)) return false
    if (priority(attacker, move, field, true) <= 0) return true
    if (field.terrain === 'psychic' && grounded(defender)) return false
    return attacker.box.ability === 'mold-breaker' ||
      !['queenly-majesty', 'armor-tail', 'dazzling'].includes(defender.box.ability)
  }
  const { attack, incoming, speed, rival, field } = checkDuel(p, foe, 'single', 'normal', allowed)
  if (!incoming) return { code: 'caution' }
  const first = attack && priority(p, attack.move, field, true)
  const order = attack && Math.sign(first - priority(foe, incoming.move, field, true) || speed - rival)
  const canHit = attack?.result.max > 0
  const details = { speed, rival, order, incoming: range(incoming) }
  if (canHit && order > 0 && attack.chance === 1) return { ...details, code: 'ko', ...range(attack) }
  if (!canHit || incoming.chance > 0 || incoming.result.pctMin > attack.result.pctMax) {
    // Re-test the same attack into the switch, preserving the original field
    // unless the incoming ability replaces weather or terrain on entry.
    const switches = back.flatMap(to => {
      const ally = own[to]
      const a = ally.box.ability
      const next = { ...field, weather: WEATHER_SETTERS[a] || field.weather, terrain: TERRAIN_SETTERS[a] || field.terrain }
      const hit = rollsFor(foe, ally, incoming.move, next, speedFor(foe, next), speedFor(ally, next))
      if (!hit || hit.result.pctMax >= 100 || !(hit.result.immune || hit.result.typeMult < 1) ||
          hit.result.pctMax >= incoming.result.pctMax) return []
      return [{ to, ...range(hit) }]
    }).sort((a, b) => a.max - b.max)
    return switches.length ? { ...details, code: 'switch', ...switches[0] } : { ...details, code: 'unsafe' }
  }
  return { ...details, code: 'pressure', ...range(attack) }
}

const cover = ['fake-out', 'follow-me', 'rage-powder', 'quick-guard', 'wide-guard']
const shields = ['protect', 'detect', 'spiky-shield', 'kings-shield', 'baneful-bunker', 'silk-trap', 'burning-bulwark']
const control = ['tailwind', 'trick-room']
function options(p, field) {
  return p.member.moves.flatMap(move => {
    if (!usable(p, move, field)) return []
    const key = slugOf(move)
    const spread = spreadMove(move, p, field.terrain)
    const kind = control.includes(key) ? 'control' : cover.includes(key) ? 'cover' : shields.includes(key) ? 'guard'
      : !p.fighter.moves.includes(move) ? null : spread ? 'spread' : 'single'
    if (!kind) return []
    return (spread || isSupport(move) ? [2] : [2, 3]).map(target => ({ move, target, kind }))
  })
}

function benefit(team, backs, setter, key, field) {
  const room = key === 'trick-room'
  for (const p of [team[setter ^ 1], ...backs]) {
    const reserve = backs.includes(p)
    // The cover user may have spent its only first-turn move or be choice
    // locked. Do not promise a follow-up attack solely on a speed change.
    if (!reserve && p.box.item?.startsWith('choice-')) continue
    if (!p.fighter.moves.some(m => usable(p, m, field, !reserve))) continue
    if (reserve && (WEATHER_SETTERS[p.box.ability] || TERRAIN_SETTERS[p.box.ability])) continue
    for (const foe of team.slice(2)) {
      const before = speedFor(p, field)
      const after = speedFor(p, field, !room)
      const rival = speedFor(foe, field)
      if (room ? before < rival : before < rival && after > rival) {
        return { reserve, user: p.box.pokemon.apiName, foe: foe.box.pokemon.apiName, before, after, rival }
      }
    }
  }
}

function executed(result, orders, setter, gain) {
  const { log, next } = result
  if (log.some(row => row.hits.some(h => h.reason === 'failed'))) return false
  for (const i of [0, 1]) {
    const row = log.find(r => r.i === i)
    if (!row || row.hits.some(h => h.j < 2 && h.damage > 0)) return false
    const key = slugOf(orders[i].move)
    if (isSupport(orders[i].move)) {
      if (row.reason !== 'support') return false
      if (cover.includes(key)) {
        const hits = log.filter(r => r.i >= 2).flatMap(r => r.hits)
        const redirect = ['follow-me', 'rage-powder'].includes(key)
        if (!hits.some(h => redirect ? h.redirected && h.j === i :
          h.j === setter && h.reason === (key === 'quick-guard' ? 'priority' : 'guard'))) return false
      }
    } else if (!row.hits.some(h => h.j >= 2 && h.damage > 0)) return false
    if (key === 'fake-out' && (row.tie || !row.hits.some(h => h.j === orders[i].target &&
      log.some(r => r.i === h.j && r.reason === 'flinch')))) return false
  }
  if (setter < 0) return true
  const room = slugOf(orders[setter].move) === 'trick-room'
  const active = room ? next.clock.room && !next.sides[0].wind && !next.sides[1].wind
    : next.sides[0].wind && !next.clock.room && !next.sides[1].wind
  return !!active && [gain.user, gain.foe].every((id, side) =>
    next.units.some(u => u.side === side && u.profile.box.pokemon.apiName === id && u.hp > 0 && !u.status))
}

// One fixed opposing command pair for every candidate and every damage roll.
// Prefer a verified speed-control turn. Otherwise compare safe damage lines.
export function doubleOpening(own, { lead, back }, foes, tactic = 'auto') {
  if (foes.length < 2) return { code: 'caution' }
  const team = [...lead.map(i => own[i]), ...foes.slice(0, 2)]
  const backs = back.map(i => own[i])
  const opposing = reserveGroups(foes, [0, 1], [], false)[0].map(i => foes[i])
  const state = startSequence(team, [backs, opposing])
  const fixed = recommendOrders(state).slice(2)
  if (fixed.some((o, i) => !usable(team[i + 2], o.move, state.field))) return { code: 'caution' }
  const taunt = team.slice(2).some(p => p.fighter.slugs.has('taunt'))
  const [left, right] = team.slice(0, 2).map(p => options(p, state.field))
  const friendly = [...left, ...right].some(o => HITS_ALLY.has(slugOf(o.move)))
  let best
  for (const a of left) for (const b of right) {
    const orders = [a, b, ...fixed]
    const setter = [a, b].findIndex(o => o.kind === 'control')
    let gain
    if (setter >= 0) {
      const key = slugOf(orders[setter].move)
      if (taunt || orders[setter ^ 1].kind !== 'cover' || (tactic !== 'auto' && tactic !== key)) continue
      gain = benefit(team, backs, setter, key, state.field)
      if (!gain) continue
    } else if (best?.gain || [a, b].some(o => o.kind === 'cover') ||
        [a, b].every(o => o.kind === 'guard')) continue
    const samples = []
    let tie = false
    for (const roll of [0, 7, 15]) {
      const result = forecast(state, orders, roll)
      if (!executed(result, orders, setter, gain)) break
      tie ||= result.log.some(r => r.tie)
      samples.push(outcome(result))
    }
    if (samples.length !== 3) continue
    const score = samples.reduce((n, s) => n + s.score, 0)
    if (best && !!best.gain === !!gain && best.score >= score) continue
    const spread = [a, b].some(o => o.kind === 'spread')
    const code = gain ? slugOf(orders[setter].move) : spread ? 'spread' : 'direct'
    best = { score, code, gain, samples, tie, taunt, friendly, orders: orders.map(({ move, target }, i) => ({
      move, target: isSupport(move) ? 'support' : spreadMove(move, team[i], state.field.terrain) ? 'area' : target,
    })) }
  }
  return best || { code: 'caution', friendly, taunt }
}
