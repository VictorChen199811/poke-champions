import { advisePlans } from './lineups'
import { explainPlans } from './explanations'
import { selectPlans } from './selection'
import { combinations } from '../battleMatchup'
import { ALL_TYPES, MAX_PER, TOTAL_EV } from '../teamStats'
import { prepareCandidates } from './candidates'
import { validateRequest, validSelection } from './validation'
import { scoreTeam, WEIGHTS } from './scoring'
import { createSnapshot } from './snapshot'
import { slotSnapshot } from './request'

// An augmenting path lets a member give up its first choice when a later
// member has no alternative. A locked item has a single possible owner.
function equip(choices) {
  const owners = new Map()
  const assigned = []
  function place(index, visited) {
    for (const item of choices[index].choices) {
      if (visited.has(item.name)) continue
      visited.add(item.name)
      const other = owners.get(item.name)
      if (other == null || place(other, visited)) {
        owners.set(item.name, index)
        assigned[index] = item
        return true
      }
    }
    return false
  }
  for (let i = choices.length - 1; i >= 0; i--) if (!place(i, new Set())) return null
  return assigned
}

function quickMetrics(rows, snapshot, request) {
  let risk = 0
  for (const type of ALL_TYPES) {
    let weak = 0, safe = false
    for (const v of rows) {
      const mult = v.defense[type]
      if (mult > 1) weak++
      if (mult >= 4) risk++
      if (mult < 1) safe = true
    }
    if (weak) risk += weak - 1 + (safe ? 0 : 2)
  }
  const attacks = new Set()
  const roles = new Set()
  let usage = 0
  for (const row of rows) {
    for (const type of row.attacks) attacks.add(type)
    for (const role of row.tags.roles) roles.add(role)
    usage += row.usage + (row.example ? 0.2 : 0)
  }
  const covered = snapshot.leaders.filter(target => {
    for (const type of attacks) if (target.multipliers[type] > 1) return true
    return false
  }).length
  const setter = rows.some(v => v.setter)
  const receiver = rows.some(v => v.receiver)
  const pair = setter && rows.some(a => a.setter && rows.some(b => a !== b && b.receiver && !(a.mega && b.mega)))
  const tactic = request.tactic === 'auto' ? 0 : pair ? 2 : setter ? 1 : receiver ? 0.25 : 0
  return { defense: -risk / 36, roles: roles.size / 8, usage: usage / rows.length, tactic, setter, receiver,
    coverage: snapshot.leaders.length ? covered / snapshot.leaders.length : attacks.size / 18 }
}

function prune(states, weights, width) {
  if (states.length <= width) return states
  const selected = new Map()
  for (const w of Object.values(weights)) {
    for (const state of states) {
      const m = state.metrics
      state.rank = m.defense * w.defense + m.roles * w.roles + m.coverage * (w.coverage + w.matchup) +
        m.usage * w.usage + m.tactic * w.synergy
    }
    states.sort((a, b) => b.rank - a.rank || a.key.localeCompare(b.key, 'en'))
    for (const s of states.slice(0, width)) selected.set(s.key, s)
  }
  return [...selected.values()]
}

function searchPool(request, snapshot, pool, size, width, cache, progress) {
  const options = pool.groups.slice(0, size).flatMap(g => g.variants)
  const steps = [...pool.cores, ...pool.holes.map(slot => ({ slot, variants: options }))]
  const weights = WEIGHTS[request.format]
  let beam = [{ rows: [], megas: 0 }]
  for (const [depth, step] of steps.entries()) {
    const remaining = steps.slice(depth + 1)
    const maxFuture = remaining.filter(s => s.variants.some(v => v.mega)).length
    const minFuture = remaining.filter(s => s.variants.every(v => v.mega)).length
    const futureSetter = remaining.some(s => s.variants.some(v => v.setter))
    const futureReceiver = remaining.some(s => s.variants.some(v => v.receiver))
    const next = new Map()
    for (const prior of beam) for (const variant of step.variants) {
      if (prior.rows.some(v => v.key === variant.key)) continue
      const megas = prior.megas + Number(variant.mega)
      if (megas + minFuture > (request.megaSlots ?? 2) ||
          (request.megaSlots != null && megas + maxFuture < request.megaSlots)) continue
      const rows = [...prior.rows, variant]
      const key = rows.map(v => v.id).sort().join('|')
      if (next.has(key)) continue
      const metrics = quickMetrics(rows, snapshot, request)
      if (request.tactic !== 'auto' && metrics.tactic < 2) {
        if (!remaining.length || (!metrics.setter && !futureSetter) || (!metrics.receiver && !futureReceiver)) continue
        if (remaining.length === 1 && !metrics.setter && !metrics.receiver) continue
      }
      const items = equip(rows)
      if (items) next.set(key, { rows, items, key, metrics, megas })
    }
    beam = prune([...next.values()], weights, width)
    progress('search', depth + 1, steps.length)
    if (!beam.length) break
  }

  const picks = combinations([0, 1, 2, 3, 4, 5], request.format === 'singles' ? 3 : 4)
  const finalists = []
  for (const [i, state] of beam.entries()) {
    const slots = Array(6)
    state.rows.forEach((v, j) => { slots[steps[j].slot] = slotSnapshot({ ...v.member, heldItem: state.items[j] }) })
    const result = scoreTeam(request, snapshot, slots, cache)
    progress('verify', i + 1, beam.length)
    if (!result.scores) continue
    const members = result.validation.members
    const legal = picks.filter(ids => validSelection(request.format, members, ids))
    if (!legal.length) continue
    const key = JSON.stringify(slots)
    const completeness = members.filter(m => snapshot.usage.has(m.display.apiName)).length
    const sources = Array(6)
    state.rows.forEach((v, j) => {
      sources[steps[j].slot] = { ...v.sources, heldItem: v.itemSources.get(state.items[j].name) }
    })
    finalists.push({ slots, sources, key, completeness, species: state.rows.map(v => v.key).sort().join('|'),
      scores: result.scores, evidence: result.evidence, metrics: result.metrics, legalCount: legal.length })
  }
  return finalists
}

export function generateTeams(request, data, progress = () => {}, { width = 30, limit = 60 } = {}) {
  progress('prepare', 0, 1)
  const snapshot = createSnapshot(request, data)
  const check = validateRequest(request, snapshot)
  const fail = error => ({ plans: [], error })
  if (!check.ready) return fail(check.errors[0] || { code: 'confirm', ...request.confirmations[0] })
  for (const [slot, locks] of request.locks.entries()) {
    if (!locks) continue
    if (locks.heldItem && !request.slots[slot].heldItem) return fail({ slot, code: 'lockedBlank', field: 'heldItem' })
    const points = request.slots[slot].statPoints
    const maximum = Object.keys(points).reduce((n, key) => n + (locks.statPoints[key] ? points[key] : MAX_PER), 0)
    if (maximum < TOTAL_EV) return fail({ slot, code: 'lockedBlank', field: 'statPoints' })
  }
  const pool = prepareCandidates(request, snapshot)
  const invalid = pool.cores.find(c => !c.variants.length)
  if (invalid) return fail({ code: 'coreData', slot: invalid.slot })
  if (pool.groups.length < pool.holes.length) return fail({ code: 'tooFew' })
  const cache = new Map()
  const candidates = []
  let expanded = false
  for (const size of [limit, limit * 2]) {
    if (size > limit) {
      expanded = true
      progress('expand', 0, 1)
    }
    const finalists = searchPool(request, snapshot, pool, size, width, cache, progress)
    candidates.push(...finalists)
    if (new Set(candidates.map(p => p.species)).size >= 3 || pool.groups.length <= size) break
  }
  const plans = advisePlans(request, snapshot, explainPlans(request, snapshot, selectPlans(candidates)))
  if (!plans.length) return fail({ code: request.tactic === 'auto' ? 'noSolution' : 'missingTacticPair' })
  return { plans, expanded, comparisons: cache.size, poolSize: Math.min(pool.groups.length, limit * (expanded ? 2 : 1)) }
}
