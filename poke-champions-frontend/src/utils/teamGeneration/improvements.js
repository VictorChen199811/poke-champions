import { attackType, isKnownStatusMove, isMegaPokemon } from '../battleRules'
import { recommendPartners, speciesKey } from '../teamCheckup'
import { calcStat, MAX_PER, STAT_KEYS, TOTAL_EV } from '../teamStats'
import { resolvedProfile, speedFor } from '../duelAnalysis'
import { optimizeSpread } from '../spreadOptimizer'
import { moveDrawbacks } from '../moveTraits'
import { prepareCandidates } from './candidates'
import { explainPlans } from './explanations'
import { advisePlans, legalSelections, opponentsFor } from './lineups'
import { slotSnapshot } from './request'
import { scoreTeam } from './scoring'
import { validateTeam } from './validation'
import { compareHealth, diagnose, healthBoard, targetValue } from './weaknesses'

const byName = (a, b) => a.name.localeCompare(b.name, 'en')
const choice = ['choice-band', 'choice-specs', 'choice-scarf']
const limited = new Set([...choice, 'assault-vest'])

function* moves({ request, snapshot, members, issue, before }) {
  if (!['advantage', 'coverage'].includes(issue.kind)) return
  const target = before.meta.leaders[issue.column]
  for (const [slot, m] of members.entries()) {
    const known = new Set(m.moves.map(move => move.name))
    const value = move => target.multipliers[attackType(move)] * move.power * (move.accuracy || 100) *
      (m.types.includes(attackType(move)) ? 1.5 : 1) *
      (move.category === 'PHYSICAL' ? m.display.attack : m.display.specialAttack)
    const pool = snapshot.moves[m.pokemon.apiName].filter(move => !known.has(move.name) &&
      move.power > 0 && target.multipliers[attackType(move)] > (issue.kind === 'coverage' ? 1 : 0) &&
      !moveDrawbacks(move.name).some(d => d.major) &&
      !['sucker-punch', 'thunderclap', 'dream-eater', 'focus-punch', 'belch', 'last-resort'].includes(move.name))
      .sort((a, b) => value(b) - value(a) || byName(a, b))
    for (const move of pool.slice(0, 6)) {
      for (const i of [3, 2, 1, 0]) {
        if (request.locks[slot]?.moves[i]) continue
        const next = slotSnapshot(m)
        next.moves[i] = { name: move.name }
        yield { kind: 'move', slot, next, move: i }
      }
    }
  }
}

// The optimizer minimizes points required for one goal. Preserve the rest of
// the spread by transferring only the deficit from unlocked donor stats.
function* spreads({ members, request, issue, before }) {
  if (issue.type || issue.kind === 'coverage') return
  for (const [slot, m] of members.entries()) {
    const { duel } = before.columns[issue.column].cells[slot]
    if (!duel.attack || !duel.incoming) continue
    const p = before.own[slot]
    const current = m.statPoints
    const locks = STAT_KEYS.filter(k => request.locks[slot]?.statPoints[k])
    const stats = Object.fromEntries(STAT_KEYS.map(k => [k, Array.from({ length: MAX_PER + 1 }, (_, n) =>
      k === 'speed' ? speedFor({ ...p, box: { ...p.box, statPoints: { ...current, speed: n } } }, duel.field)
        : calcStat(m.display, k, { ...current, [k]: n }, m.nature))]))
    const checks = []
    if (issue.kind !== 'tank' && duel.order <= 0) checks.push({ kind: 'speed', targetSpeed: duel.rival,
      rules: { myMult: 1, myRank: 0, foeMult: 1, foeRank: 0, reverse: false }, keys: ['speed'] })
    if (issue.kind === 'advantage' && duel.attack.chance !== 1) {
      checks.push({ kind: 'ko', scenario: duel.attack.scenario, keys: ['attack', 'specialAttack', 'defense'] })
    }
    if (issue.kind !== 'speed' && !duel.survives) {
      checks.push({ kind: 'tank', scenario: duel.incoming.scenario, keys: ['hp', 'defense', 'specialDefense'] })
    }
    for (const check of checks) for (const key of check.keys) {
      if (locks.includes(key) || current[key] >= MAX_PER) continue
      const result = optimizeSpread({ current, stats, checks: [check], budget: TOTAL_EV,
        locks: STAT_KEYS.filter(k => k !== key) })
      if (!result.points) continue
      const need = result.points[key] - current[key]
      if (need <= 0) continue
      const donors = STAT_KEYS.filter(k => k !== key && !locks.includes(k) && current[k])
      for (const first of donors) {
        const next = slotSnapshot(m)
        let left = need
        for (const k of [first, ...donors.filter(d => d !== first)]) {
          const n = Math.min(next.statPoints[k], left)
          next.statPoints[k] -= n
          left -= n
        }
        if (left) continue
        next.statPoints[key] += need
        yield { kind: 'spread', slot, next, need }
      }
    }
  }
}

function* items({ members, request, snapshot, issue }) {
  if (issue.kind === 'coverage') return
  const names = issue.type ? (issue.type === 'ground' ? ['air-balloon'] : [])
    : issue.kind === 'speed' ? ['choice-scarf']
      : ['focus-sash', 'life-orb', 'expert-belt', 'assault-vest', 'air-balloon', ...choice]
  for (const [slot, m] of members.entries()) {
    if (request.locks[slot]?.heldItem || isMegaPokemon(m.display)) continue
    for (const name of names) {
      if (!snapshot.items.has(name) || members.some(x => x.heldItem.name === name)) continue
      if (limited.has(name) && m.moves.some(isKnownStatusMove)) continue
      yield { kind: 'item', slot, next: { ...slotSnapshot(m), heldItem: { name } } }
    }
  }
}

function* partners({ members, request, snapshot, issue, before }) {
  const { groups } = prepareCandidates(request, snapshot)
  const used = new Set(members.map(m => speciesKey(m.pokemon)))
  const pool = groups.flatMap(g => g.variants).filter(v => !used.has(v.key))
  const megas = members.filter(m => isMegaPokemon(m.display)).length
  for (const [slot, m] of members.entries()) {
    if (request.slots[slot]) continue
    const candidates = pool.flatMap(v => {
      const count = megas - Number(isMegaPokemon(m.display)) + Number(v.mega)
      if (count > 2 || (request.megaSlots != null && count !== request.megaSlots)) return []
      const item = v.choices.find(i => !members.some((m, j) => j !== slot && m.heldItem.name === i.name))
      if (!item) return []
      const member = { ...v.member, heldItem: item }
      return [{ member, profile: resolvedProfile(member), sources: { ...v.sources, heldItem: v.itemSources.get(item.name) } }]
    })
    let shortlist
    if (issue.type) {
      // A base form and its Mega can have different resistances. Rank each
      // form separately so one profile cannot hide the other's resistance.
      shortlist = [false, true].flatMap(mega => {
        const forms = candidates.filter(c => isMegaPokemon(c.member.display) === mega)
        const profiles = new Map(forms.map(c => [c.member.pokemon.apiName, c.profile]))
        const ranked = recommendPartners(before.report, forms.map(c => c.member.pokemon),
          { byName: new Map() }, issue.type, slot, { profiles, distinct: false, limit: 24 })
        return ranked.flatMap(r => forms.filter(c => c.member.pokemon === r.pokemon))
      })
    } else {
      const target = before.meta.leaders[issue.column]
      const score = c => {
        const f = c.profile.fighter
        if (issue.kind === 'speed') return f.speed
        if (issue.kind === 'tank') return f.stats.hp * (f.stats.def + f.stats.spd)
        return Math.max(0, ...f.moves.map(move => (target.multipliers[attackType(move)] || 0) *
          (move.power || 0) * (move.category === 'PHYSICAL' ? f.stats.atk : f.stats.spa)))
      }
      shortlist = candidates.sort((a, b) => score(b) - score(a)).slice(0, 24)
    }
    for (const { member, sources } of shortlist) {
      yield { kind: 'partner', slot, next: slotSnapshot(member), sources }
    }
  }
}

function sourcesFor(plan, edit) {
  const sources = structuredClone(plan.sources)
  const { kind, slot, move, next } = edit
  const row = sources[slot]
  if (kind === 'partner') sources[slot] = edit.sources
  if (kind === 'move') row.moves[move] = 'rule'
  if (kind === 'item') row.heldItem = 'rule'
  if (kind === 'spread') for (const k of STAT_KEYS) {
    if (next.statPoints[k] !== plan.slots[slot].statPoints[k]) row.statPoints[k] = 'rule'
  }
  return sources
}

export function rebuildPlans(request, snapshot, plans, names) {
  return advisePlans(request, snapshot, explainPlans(request, snapshot, plans), names)
}

// Search on demand in the worker. Never chain edits while evaluating a goal.
export function improvePlan(request, snapshot, plans, names, { index, issueIndex }) {
  const plan = plans[index]
  const { members, ready } = validateTeam(request, snapshot, plan.slots)
  if (!ready || plan.key !== JSON.stringify(plan.slots)) throw new Error('invalidPlan')
  const foes = opponentsFor(snapshot, names).groups.flat()
  const before = healthBoard(members, foes, request.format)
  const issue = diagnose(before)[issueIndex]
  if (!issue || JSON.stringify(issue) !== JSON.stringify(plan.issues[issueIndex])) throw new Error('stale')
  const env = { request, snapshot, members, before, issue }
  const cache = new Map()
  const tried = new Set()
  for (const stage of [moves, spreads, items, partners]) {
    let best
    for (const edit of stage(env)) {
      const { slot, next, kind } = edit
      const slots = plan.slots.slice()
      slots[slot] = next
      const key = JSON.stringify(slots)
      if (tried.has(key)) continue
      tried.add(key)
      const checked = validateTeam(request, snapshot, slots)
      if (!checked.ready) continue
      const species = checked.members.map(m => speciesKey(m.pokemon)).sort().join('|')
      if (kind === 'partner' && plans.some(p => p.species === species)) continue
      const after = healthBoard(checked.members, foes, request.format, before, slot)
      const gain = (targetValue(after, issue) - issue.before) * (issue.kind === 'shared' ? -1 : 1)
      if (gain <= 0) continue
      const result = scoreTeam(request, snapshot, slots, cache)
      if (!result.scores) continue
      const diff = compareHealth(before, after, issue, slot)
      diff.roles = plan.evidence.tags[slot].roles.filter(role => !result.evidence.tags[slot].roles.includes(role))
      const cost = diff.roles.length + diff.losses.reduce((sum, loss) => sum + loss.foes.length, 0) + diff.types.length
      const objective = plan.direction === 'alternative' ? 'balanced' : plan.direction
      const value = result.scores[objective]
      const points = edit.need ?? 0
      if (best && (cost > best.cost || (cost === best.cost &&
          (points > best.points || (points === best.points && value <= best.value))))) continue
      const { scores, metrics, evidence } = result
      const legal = legalSelections(request.format, checked.members)
      if (!legal.length) continue
      const legalCount = new Set(legal.map(o => o.ids.join(','))).size
      const completeness = checked.members.filter(m => snapshot.usage.has(m.display.apiName)).length
      best = { cost, value, points, change: { ...diff, slot, kind, move: edit.move },
        plan: { ...plan, key, slots, species, legalCount, completeness, sources: sourcesFor(plan, edit), scores, metrics, evidence } }
    }
    if (best) {
      const updated = plans.slice()
      updated[index] = best.plan
      return { plans: rebuildPlans(request, snapshot, updated, names), change: best.change }
    }
  }
  return { plans, unchanged: tried.size ? 'noGain' : 'noCandidate' }
}
