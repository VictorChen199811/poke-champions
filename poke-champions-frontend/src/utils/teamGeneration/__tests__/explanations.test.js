import { describe, expect, it, vi } from 'vitest'
import { freshCatalog } from '../../../api/teamGeneration'
import { checkTeam } from '../../teamCheckup'
import { attackType } from '../../battleRules'
import { HITS_ALLY, slugOf } from '../../battleMatchup'
import { confirmPlan, preparePreviews } from '../session'
import { slotChanges, tailwindGain } from '../explanations'
import { validSelection, validateTeam } from '../validation'
import { generateTeams } from '../search'
import { fixture } from './fixture'

describe.each(['singles', 'doubles'])('%s explanations', format => {
  it('supports every statement with slots, a legal selection and actual moves', () => {
    const { request, data, snapshot, team } = fixture(format)
    const r = request({ slots: [team[0], team[1], null, null, null, null], tactic: 'tailwind' })
    const [p] = generateTeams(r, data).plans
    expect(p.reasons.length).toBeGreaterThan(0)
    const { members } = validateTeam(r, snapshot, p.slots)
    const checked = checkTeam(members, snapshot)
    expect(p.changes.map(d => d.kind)).toEqual(['kept', 'kept', 'added', 'added', 'added', 'added'])
    const { lead, back } = p.selection
    expect(lead.length).toBe(format === 'singles' ? 1 : 2)
    expect(validSelection(format, members, [...lead, ...back])).toBe(true)
    expect(lead).toContain(p.opening.from)
    expect(members[p.opening.from].moves[p.opening.move].name).toBe('tailwind')
    const reason = p.reasons.find(f => f.code === 'resist')
    expect(reason).toBeDefined()
    expect(checked.team[reason.from].defense[reason.type]).toBe(reason.before)
    expect(checked.team[reason.to].defense[reason.type]).toBe(reason.after)
    expect(reason.before).toBeGreaterThan(1)
    expect(reason.after).toBeLessThan(1)
    expect(p.risk.weak).toBe(checked.defense.find(d => d.type === p.risk.type).weak)
    expect(p.improvement.type).toBe(p.risk.type)
    expect(p.sources[0].moves).toEqual(Array(4).fill('draft'))
    expect(p.sources[0].heldItem).toBe('draft')
    expect(p.sources[0].statPoints.hp).toBe('draft')
    expect(p.sources[2].nature).toBe('estimate')
    expect(p.sources.every(s => s.heldItem && s.ability && s.moves.length === 4 && s.moves.every(Boolean))).toBe(true)
    expect(structuredClone(p)).toEqual(p)
  })

  it('does not invent opponents, speed gains or unsafe opening attacks without a ranking', () => {
    const { data, request, snapshot } = fixture(format)
    data.ranking = null
    data.opponents = {}
    const [p] = generateTeams(request(), data).plans
    expect(p.reasons.every(f => !f.opponent && f.code !== 'tailwind')).toBe(true)
    expect(p.risk.opponent).toBeUndefined()
    const { members } = validateTeam(request(), snapshot, p.slots)
    if (p.opening.code === 'attack') {
      const move = members[p.opening.from].moves[p.opening.move]
      expect(attackType(move)).toBeTruthy()
      if (format === 'doubles') expect(HITS_ALLY.has(slugOf(move))).toBe(false)
    }
  })
})

it('requires a real Tailwind move and strict before/after order reversal for the same target', () => {
  const { team } = fixture()
  const links = [{ from: 0, to: 4, kind: 'tailwind' }]
  const gain = speed => tailwindGain(team, links, [{ pokemon: team[1].pokemon, speed }])
  const evidence = gain(90)
  expect(evidence).toMatchObject({ code: 'tailwind', from: 0, to: 4, opponent: 'garchomp', move: 0, speed: 90 })
  expect(evidence.after).toBe(2 * evidence.before)
  for (const speed of [1, evidence.before, evidence.after, 999]) expect(gain(speed)).toBeNull()
  team[0].moves.shift()
  expect(gain(90)).toBeNull()
})

it('reports the actual item after reassignment and distinguishes public hints, locked and inferred fields', () => {
  const { request, team, data } = fixture()
  data.opponents.garchomp.heldItem = team[0].heldItem
  data.references[0].slots = structuredClone(team)
  data.references[0].slots[1].heldItem = team[0].heldItem
  const [p] = generateTeams(request({ megaSlots: 0 }), data).plans
  const idx = p.slots.findIndex(m => m.pokemon.apiName === 'garchomp')
  expect(p.slots[idx].heldItem.name).not.toBe(team[0].heldItem.name)
  expect(p.sources[idx]).toMatchObject({ nature: 'public', moves: Array(4).fill('public'), heldItem: 'rule' })
  expect(p.sources[0].heldItem).toBe('draft')
  expect(p.sources[idx].statPoints.attack).toBe('public')
})

it('diffs per position, including removed base abilities, individual moves and zero points', () => {
  const { request } = fixture()
  const original = request().slots
  original[0].baseAbility = { name: 'old' }
  const after = structuredClone(original)
  after[0].baseAbility = null
  after[0].moves[1] = { name: 'moonlight' }
  after[0].statPoints.speed = 0
  expect(slotChanges(original, after)[0]).toEqual({ slot: 0, kind: 'changed', fields: [
    { field: 'baseAbility', from: 'old', to: null },
    { field: 'moves.1', from: 'moonblast', to: 'moonlight' },
    { field: 'statPoints.speed', from: 32, to: 0 },
  ] })
})

it('revalidates fresh learnsets, selection, rules and target format immediately before applying', async () => {
  const { request, data } = fixture()
  const r = request()
  const catalog = field => Object.fromEntries(Object.values(data[field]).flat().map(m => [m.name, m]))
  const batch = { moves: catalog('moves'), abilities: catalog('abilities'),
    pokemon: Object.fromEntries(data.roster.map(({ apiName }) => [apiName, {
      moves: data.moves[apiName], abilities: data.abilities[apiName],
    }])) }
  const api = {
    getPokemonList: vi.fn(async () => ({ data: data.roster })),
    getDetailsBatch: vi.fn(async () => ({ data: batch })),
    getItems: vi.fn(async () => ({ data: data.items })),
  }
  const updated = await freshCatalog(api, api)
  expect(api.getPokemonList.mock.calls).toEqual([[{ fresh: true }]])
  expect(api.getDetailsBatch.mock.calls).toEqual([[{ fresh: true }]])
  expect(api.getItems.mock.calls).toEqual([[]])
  const [p] = generateTeams(r, data).plans
  const [preview] = preparePreviews(r, { ...data, batch }, [p])
  const apply = (plan = p, format = r.format, rules = r.rulesVersion) =>
    confirmPlan(r, { ...data, ...updated }, plan, preview, format, rules)
  const verified = apply()
  expect(verified).toEqual(preview)
  expect(verified).not.toBe(preview)
  expect(() => apply(p, 'singles')).toThrow('stale')
  expect(() => apply(p, r.format, 'other')).toThrow('stale')
  expect(() => apply({ ...p, selection: { lead: [0, 0], back: [2, 3] } })).toThrow('stale')
  delete batch.moves.tailwind
  expect(() => apply()).toThrow('stale')
})

it('names a real resistance for a shared weakness and never invents one for an exposed type', () => {
  const { request, data, team } = fixture()
  const slots = team.map((m, i) => i ? m : null)
  const r = request({ slots, megaSlots: 0 })
  for (const resistant of [true, false]) {
    for (const p of data.roster) p.types = [resistant && p.apiName === 'slowbro' ? 'flying' : 'normal']
    const [plan] = generateTeams(r, data).plans
    if (resistant) {
      expect(plan.improvement).toMatchObject({ code: 'shared', type: 'fighting', to: 4, after: 0.5 })
    } else {
      expect(plan.improvement.code).toBe('exposed')
      expect(plan.improvement.to).toBeUndefined()
    }
  }
})

it('provides matching placeholders for complete sentences across the three locales', async () => {
  const translations = await Promise.all(['zh-TW', 'en', 'ja'].map(l => import('../../../i18n/locales/' + l + '.json')))
  const keys = obj => Object.fromEntries(Object.entries(obj).map(([key, value]) =>
    [key, typeof value === 'string' ? (value.match(/\{\w+\}/g) ?? []).sort() : keys(value)]))
  const [base, ...others] = translations.map(l => keys(l.default.generation.notes))
  for (const other of others) expect(other).toEqual(base)
})
