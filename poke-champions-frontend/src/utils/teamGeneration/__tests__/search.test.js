import { combinations } from '../../battleMatchup'
import { prepareCandidates } from '../candidates'
import { scoreTeam } from '../scoring'
import { describe, it, expect } from 'vitest'
import { generateTeams } from '../search'
import { createSnapshot } from '../snapshot'
import { validateTeam, validSelection } from '../validation'
import { fixture } from './fixture'

describe.each(['singles', 'doubles'])('%s completion', format => {
  it.each([1, 2, 3, 4, 5])('keeps %i scattered cores and matches exhaustive search on a small pool', n => {
    const { request, data, team } = fixture(format)
    const keys = [4, 1, 5, 0, 2].slice(0, n)
    const slots = team.map((m, i) => keys.includes(i) ? m : null)
    const r = request({ slots })
    const copy = structuredClone({ r, data })
    const result = generateTeams(r, data)
    const full = generateTeams(r, data, undefined, { width: Infinity, limit: Infinity })
    expect(result.error).toBeUndefined()
    expect(result.plans.length).toBe(1)
    expect(result.plans[0].scores).toEqual(full.plans[0].scores)
    expect(result.plans[0].legalCount).toBe(format === 'singles' ? 20 : 15)
    expect(validateTeam(r, createSnapshot(r, data), result.plans[0].slots).ready).toBe(true)
    expect({ r, data }).toEqual(copy)
  })
})
it('locks moves by position, can require two Megas and never skips a banned core', () => {
  const { data, team, request } = fixture()
  const slots = [{ ...team[0], moves: [null, null, team[0].moves[0]] }, null, null, null, null, null]
  const result = generateTeams(request({ slots, megaSlots: 2, tactic: 'tailwind' }), data)
  expect(result.plans[0]?.slots[0].moves[2].name).toBe('tailwind')
  expect(result.plans[0].legalCount).toBe(9)
  expect(generateTeams(request({ excluded: [team[0].pokemon] }), data).error.code).toBe('excludedSpecies')
  expect(generateTeams(request({ tactic: 'snow' }), data).error.code).toBe('missingTacticPair')
})
it('rejects missing catalogs or impossible items instead of returning a partial team', () => {
  const { data, request } = fixture()
  expect(generateTeams(request(), { ...data, items: data.items.slice(0, 2) }).plans).toEqual([])
  delete data.moves.whimsicott
  expect(generateTeams(request(), data).error.code).toBe('missingCatalog')
})

function expandedFixture(format) {
  const f = fixture(format)
  const { data, team } = f
  for (const [i, type] of ['electric', 'steel', 'ice', 'dark'].entries()) {
    const name = 'extra-' + i
    const base = team[i + 1]
    const pokemon = { ...base.pokemon, apiName: name, nationalDexNumber: 2000 + i, types: [type] }
    data.roster.push(pokemon)
    data.moves[name] = base.moves
    data.abilities[name] = [base.ability]
    const heldItem = { name: 'item-' + i }
    data.items.push(heldItem)
    data.opponents[name] = { ...base, pokemon, heldItem }
  }
  return f
}

it.each(['singles', 'doubles'])('compares %s beam results with all 126 legal species sets', format => {
  const { data, request } = expandedFixture(format)
  const r = request({ megaSlots: 0 })
  const beam = generateTeams(r, data)
  expect(beam.plans).toHaveLength(3)
  expect(new Set(beam.plans.map(p => p.species)).size).toBe(3)
  const snapshot = createSnapshot(r, data)
  for (const p of beam.plans) expect(validateTeam(r, snapshot, p.slots).ready).toBe(true)
  const { cores, groups } = prepareCandidates(r, snapshot)
  const sets = combinations(groups, 5)
  expect(sets).toHaveLength(126)
  // Each preferred item is distinct here. No beam, pruning or matcher is
  // involved in the oracle. Evaluate even the teams that would rank last.
  const best = Math.max(...sets.map(set => {
    const slots = [...cores, ...set].map(g => g.variants[0].member)
    return scoreTeam(r, snapshot, slots).scores.balanced
  }))
  const gap = best - beam.plans[0].scores.balanced
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThanOrEqual(0.00001)
  data.roster.reverse()
  data.items.reverse()
  expect(generateTeams(r, data)).toEqual(beam)
  const phases = []
  const retry = generateTeams(r, data, p => phases.push(p), { limit: 5 })
  expect(retry.plans).toEqual(beam.plans)
  expect(phases.filter(p => p === 'expand')).toHaveLength(1)
})

it.each(['trick-room', 'rain'])('requires a real legal pair for %s', tactic => {
  const { request, data } = fixture()
  const result = generateTeams(request({ tactic }), data)
  expect(result.plans[0]?.evidence.links.some(link => link.kind === tactic)).toBe(true)
})

it('reassigns a contested item, but never an intentionally blank field', () => {
  const { request, data, team } = fixture()
  data.opponents.garchomp.heldItem = team[0].heldItem
  const { plans } = generateTeams(request(), data)
  expect(plans[0].slots[0].heldItem).toEqual(team[0].heldItem)
  expect(new Set(plans[0].slots.map(m => m.heldItem.name)).size).toBe(6)
  const slots = [{ ...team[0], heldItem: null }, null, null, null, null, null]
  expect(generateTeams(request({ slots, locks: [{ heldItem: true }] }), data).error)
    .toEqual({ code: 'lockedBlank', field: 'heldItem', slot: 0 })
})

it.each([['sun', 'drought', 'fire'], ['snow', 'snow-warning', 'ice'], ['sand', 'sand-stream', 'rock']])(
  'reserves a setter and beneficiary for %s even without rankings', (tactic, name, type) => {
    const { request, data } = fixture()
    data.ranking = null
    data.opponents = {}
    data.abilities.pelipper = [{ name }]
    data.roster.find(m => m.apiName === 'kingdra').types = [type]
    const { plans } = generateTeams(request({ tactic }), data)
    expect(plans[0].evidence.links.some(link => link.kind === tactic)).toBe(true)
    expect(plans[0].metrics.matchup).toBeNull()
  })

it.each(['singles', 'doubles'])('offers three different sixth members for five fixed %s cores', format => {
  const { data, request, team } = expandedFixture(format)
  const slots = team.map((m, i) => i === 3 ? null : m)
  const r = request({ slots, megaSlots: 0 })
  const { plans } = generateTeams(r, data)
  expect(plans.map(p => p.direction)).toEqual(['balanced', 'offense', 'counter'])
  expect(new Set(plans.map(p => p.slots[3].pokemon.apiName)).size).toBe(3)
  for (const p of plans) {
    expect(validateTeam(r, createSnapshot(r, data), p.slots).ready).toBe(true)
    for (const [i, m] of r.slots.entries()) if (m) expect(p.slots[i]).toEqual(m)
  }
  const extras = data.roster.filter(p => p.apiName.startsWith('extra-'))
  const two = generateTeams(request({ slots, excluded: extras.slice(1) }), data)
  expect(two.plans).toHaveLength(2)
  expect(generateTeams(request({ slots, excluded: extras }), data).plans).toHaveLength(1)
  expect(generateTeams(request({ slots, excluded: [...extras, team[3].pokemon] }), data).plans).toHaveLength(0)
})

it('keeps the two Tailwind cores and compares the same opponents even with partial data', () => {
  const { data, request, team } = expandedFixture('doubles')
  const r = request({ slots: [team[0], null, null, team[1], null, null], tactic: 'tailwind' })
  delete data.opponents.charizard
  const { plans } = generateTeams(r, data)
  expect(plans).toHaveLength(3)
  for (const plan of plans) {
    expect(plan.slots[0]).toEqual(r.slots[0])
    expect(plan.slots[3]).toEqual(r.slots[3])
    expect(plan.evidence.matchup.total).toBe(5)
    expect(plan.changes).toHaveLength(6)
    expect(plan.sources).toHaveLength(6)
    expect(plan.risk.code).toBeTruthy()
    expect(plan.improvement.code).toBeTruthy()
    expect(plan.reasons.length).toBeGreaterThan(0)
    const checked = validateTeam(r, createSnapshot(r, data), plan.slots)
    expect(validSelection(r.format, checked.members, [...plan.selection.lead, ...plan.selection.back])).toBe(true)
    expect(plan.selection.lead).toContain(plan.opening.from)
    expect(plan.slots[plan.opening.from].moves[plan.opening.move].name).toBe('tailwind')
    expect(plan.evidence.opponents.map(o => o.id)).toEqual(plans[0].evidence.opponents.map(o => o.id))
    expect(plan.evidence.missing).toEqual([{ id: 'charizard', reason: 'missingProfile' }])
    for (const other of plans) if (other !== plan) {
      expect(plan.species.split('|').filter(k => !other.species.split('|').includes(k)).length).toBeGreaterThanOrEqual(2)
    }
  }
  data.ranking = null
  const offline = generateTeams(r, data)
  expect(offline.plans.map(p => p.direction)).toEqual(['balanced', 'offense', 'alternative'])
  for (const p of offline.plans) expect(p.metrics).toMatchObject({ matchup: null, speed: null, usage: null, coverage: null })
})

it('keeps all four fixed moves even if the requested setter must come from another slot', () => {
  const { data, request, team } = expandedFixture('doubles')
  const tailwind = team[0].moves[0]
  const substitute = { ...tailwind, name: 'substitute' }
  data.moves.whimsicott.push(substitute)
  team[0].moves[0] = substitute
  const r = request({ slots: [team[0], null, null, team[1], null, null], tactic: 'tailwind' })
  expect(generateTeams(r, data).error.code).toBe('missingTacticPair')
  data.moves.pelipper.push(tailwind)
  const { plans } = generateTeams(r, data)
  expect(plans.length).toBeGreaterThan(0)
  for (const p of plans) {
    expect(p.slots[0]).toEqual(r.slots[0])
    expect(p.slots[3]).toEqual(r.slots[3])
    expect(p.opening.from).not.toBe(0)
    expect(p.slots[p.opening.from].moves[p.opening.move].name).toBe('tailwind')
  }
})

it.each(['singles', 'doubles'])('keeps unranked %s cores and stable fallback sets across catalog permutations', format => {
  const { data, request } = expandedFixture(format)
  const rare = data.roster.find(p => p.apiName === 'extra-1')
  const initial = request({ slots: [null, null, { pokemon: rare }, null, null, null] })
  const r = request({ slots: initial.slots, locks: initial.locks })
  data.abilities[rare.apiName].push({ name: 'pressure' })
  data.moves[rare.apiName] = ['growl', 'reflect', 'substitute', 'protect', 'rest'].map(name => ({ name, category: 'STATUS' }))
  data.ranking = null
  data.opponents = {}
  const plans = generateTeams(r, data).plans
  expect(plans).toHaveLength(3)
  for (const p of plans) {
    expect(p.slots[2].pokemon.apiName).toBe(rare.apiName)
    expect(validateTeam(r, createSnapshot(r, data), p.slots).ready).toBe(true)
  }
  data.roster.reverse()
  data.items.reverse()
  data.moves[rare.apiName].reverse()
  data.abilities[rare.apiName].reverse()
  expect(generateTeams(r, data).plans).toEqual(plans)
})

it('keeps a singles pivot and its ground switch-in across all three teams', () => {
  const { data, request, team } = expandedFixture('singles')
  const r = request({ slots: [team[2], null, team[1], null, null, null], megaSlots: 0 })
  const { plans } = generateTeams(r, data)
  expect(plans).toHaveLength(3)
  for (const plan of plans) {
    expect(plan.slots[0].moves[2].name).toBe('u-turn')
    expect(plan.evidence.links).toContainEqual({ kind: 'pivot', from: 0, to: 2 })
    expect(plan.selection.lead).toHaveLength(1)
    expect(plan.selection.back).toHaveLength(2)
  }
})
