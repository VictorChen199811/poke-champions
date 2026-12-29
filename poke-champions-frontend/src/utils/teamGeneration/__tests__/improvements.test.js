import { describe, expect, it } from 'vitest'
import { fixture, named } from './fixture'
import { scoreTeam } from '../scoring'
import { slotSnapshot } from '../request'
import { createSnapshot } from '../snapshot'
import { improvePlan, rebuildPlans } from '../improvements'
import { generateTeams } from '../search'
import { opponentsFor } from '../lineups'
import { compareHealth, diagnose, healthBoard } from '../weaknesses'
import { validSelection, validateTeam } from '../validation'
import { speciesKey } from '../../teamCheckup'

function setup(format = 'singles') {
  const { team, data, request } = fixture(format)
  const start = (options = {}, names = []) => {
    const r = request(options)
    const snapshot = createSnapshot(r, data)
    const slots = team.map(slotSnapshot)
    const { evidence, metrics, scores } = scoreTeam(r, snapshot, slots)
    const sources = slots.map(() => ({ moves: Array(4).fill('draft'), statPoints: {} }))
    const plans = rebuildPlans(r, snapshot, [{ slots, species: team.map(m => speciesKey(m.pokemon)).sort().join('|'),
      key: JSON.stringify(slots), direction: 'balanced', sources, scores, metrics, evidence }], names)
    const run = kind => {
      const issueIndex = plans[0].issues.findIndex(r => r.kind === kind)
      expect(issueIndex, JSON.stringify(plans[0].issues)).toBeGreaterThanOrEqual(0)
      return improvePlan(r, snapshot, plans, names, { index: 0, issueIndex })
    }
    return { r, plans, snapshot, run }
  }
  return { team, data, start }
}

function addMon(data, member, types, speed) {
  const extra = structuredClone(member)
  extra.pokemon = { ...extra.pokemon, apiName: 'extra', nationalDexNumber: 999, speed, types }
  data.roster.push(extra.pokemon)
  data.moves.extra = extra.moves
  data.abilities.extra = [extra.ability]
  return extra.pokemon
}

describe.each(['singles', 'doubles'])('%s health checks', format => {
  it('ranks up to three issues without fabricating opponent evidence offline', () => {
    const { data, start } = setup(format)
    data.opponents = {}
    for (const p of data.roster) p.types = ['normal']
    const { plans, run } = start()
    expect(plans[0].issues).toEqual([expect.objectContaining({ kind: 'exposed', type: 'fighting', before: 0 })])
    const saved = structuredClone(plans)
    const result = run('exposed')
    expect(result.unchanged).toBeTruthy()
    expect(result.plans).toEqual(saved)
  })

  it('tries one move first, protects locks, and rebuilds advice from the revised set', () => {
    const { team, data, start } = setup(format)
    for (const p of data.roster) p.types = ['normal']
    const move = { name: 'close-combat', category: 'PHYSICAL', power: 120, type: 'fighting' }
    data.moves.whimsicott.push(move)
    data.moves.garchomp.push(move)
    const names = ['slowbro']
    const { plans, run, r, snapshot } = start({ tactic: 'tailwind' }, names)
    const saved = structuredClone(plans)
    const { change, plans: revised } = run('coverage')
    expect(change).toMatchObject({ kind: 'move', slot: 1, issue: { before: 0, foe: 'slowbro' }, after: 1, total: 1 })
    const [p] = revised
    expect(plans).toEqual(saved)
    expect(p.slots[0]).toEqual(r.slots[0])
    expect(p.slots[1].moves[change.move]).toEqual(named('close-combat'))
    expect(p.sources[1].moves[change.move]).toBe('rule')
    expect(p.key).toBe(JSON.stringify(p.slots))
    expect(p.issues.some(i => i.kind === 'coverage')).toBe(false)
    expect(p.advice.source).toBe('specified')
    const { members, ready } = validateTeam(r, snapshot, p.slots)
    expect(ready).toBe(true)
    expect(validSelection(format, members, [...p.selection.lead, ...p.selection.back])).toBe(true)
    const foes = opponentsFor(snapshot, names).groups.flat()
    const board = healthBoard(members, foes, format)
    expect(p.issues).toEqual(diagnose(board))
    expect(p.metrics).toEqual(scoreTeam(r, snapshot, p.slots).metrics)
    expect(rebuildPlans(r, snapshot, saved, names)).toEqual(plans)
    expect(rebuildPlans(r, snapshot, saved, ['pelipper'])[0].advice.foes[0].pokemon.apiName).toBe('pelipper')
  })
})

it('moves the minimum number of points to beat a tie without touching locked stats or changing items', () => {
  const { team, data, start } = setup()
  data.roster.forEach(p => { p.speed = p.apiName === 'whimsicott' ? 150 : 50 })
  team[0].statPoints = { ...team[0].statPoints, hp: 32, speed: 2 }
  data.opponents.whimsicott.statPoints = { ...team[0].statPoints }
  data.items.push(named('choice-scarf'))
  const { run, r } = start({ locks: [{ statPoints: { hp: false, speed: false } }] }, ['whimsicott'])
  const { plans: [p], change } = run('speed')
  expect(change).toMatchObject({ kind: 'spread', slot: 0, after: 1 })
  expect(p.slots[0].statPoints).toEqual({ ...r.slots[0].statPoints, hp: 31, speed: 3 })
  expect(p.slots[0].heldItem).toEqual(r.slots[0].heldItem)
})

it('tries an item when speed is already maxed and preserves all other fields', () => {
  const { team, data, start } = setup()
  data.items.push(named('choice-scarf'))
  data.roster.forEach(p => { p.speed = p.apiName === 'kingdra' ? 170 : 60 })
  const { run, plans } = start({ slots: [null, team[1], null, null, null, null] }, ['kingdra'])
  const result = run('speed')
  expect(result.change).toMatchObject({ kind: 'item', slot: 3, after: 1 })
  expect(result.plans[0].slots[3]).toEqual({ ...plans[0].slots[3], heldItem: named('choice-scarf') })
})

it('respects exclusions and replaces only a non-core with a verified resistance', () => {
  const { team, data, start } = setup()
  data.opponents = {}
  data.roster.forEach(p => { p.types = ['normal'] })
  const extra = addMon(data, team[5], ['ghost'], 85)
  const slots = [...team.slice(0, 5), null]
  const { run, plans } = start({ slots })
  const result = run('exposed')
  expect(result.change).toMatchObject({ kind: 'partner', slot: 5, after: 1, total: 0 })
  expect(result.plans[0].slots.slice(0, 5)).toEqual(plans[0].slots.slice(0, 5))
  expect(result.plans[0].slots[5].pokemon.apiName).toBe('extra')
  expect(start({ slots, excluded: [extra] }).run('exposed').unchanged).toBeTruthy()
})

it('checks speed-only replacements through duels even without a type resistance', () => {
  const { team, data, start } = setup()
  data.roster.forEach(p => { p.speed = p.apiName === 'whimsicott' ? 155 : 40 })
  addMon(data, team[5], ['normal'], 200)
  const { run } = start({ slots: [...team.slice(0, 5), null] }, ['whimsicott'])
  expect(run('speed').change).toMatchObject({ kind: 'partner', slot: 5, after: 1 })
})

it('names a lost KO even if another team member still covers the opponent', () => {
  const { data, start } = setup()
  const { snapshot, plans, r } = start()
  const { members } = validateTeam(r, snapshot, plans[0].slots)
  const foes = opponentsFor(snapshot, ['garchomp']).groups.flat()
  const move = { name: 'ice-beam', type: 'ice', power: 200, category: 'SPECIAL' }
  const strong = members.map(m => ({ ...m, moves: [move] }))
  const before = healthBoard(strong, foes, r.format)
  strong[0].moves = [{ name: 'tackle', type: 'normal', power: 40, category: 'PHYSICAL' }]
  const after = healthBoard(strong, foes, r.format, before, 0)
  const diff = compareHealth(before, after, { kind: 'speed', column: 0 }, 0)
  expect(diff.losses).toContainEqual({ kind: 'ko', foes: ['garchomp'] })
  expect(diff.totals).toContainEqual({ kind: 'ko', before: 1, after: 1 })
})

it('rejects a stale target after changing opponents', () => {
  const { request, data, snapshot } = fixture()
  const r = request()
  const { plans } = generateTeams(r, data)
  plans[0].issues = [{ kind: 'speed', foe: 'other' }]
  expect(() => improvePlan(r, snapshot, plans, ['slowbro'], { index: 0, issueIndex: 0 })).toThrow('stale')
})

it('keeps placeholders in sync in every locale', async () => {
  const translations = await Promise.all(['zh-TW', 'en', 'ja'].map(l => import('../../../i18n/locales/' + l + '.json')))
  const keys = obj => Object.fromEntries(Object.entries(obj).map(([key, value]) =>
    [key, typeof value === 'string' ? (value.match(/\{\w+\}/g) ?? []).sort() : keys(value)]))
  for (const t of translations.slice(1)) expect(keys(t.default.generation.fix)).toEqual(keys(translations[0].default.generation.fix))
})

it('prevents removing the only setter when the tactic would be lost', () => {
  const { team, data, start } = setup()
  data.roster.forEach(p => { p.types = ['normal'] })
  data.moves.whimsicott.push({ name: 'focus-blast', type: 'fighting', power: 120, category: 'SPECIAL' })
  const { run, plans } = start({ tactic: 'tailwind', locks: [{ moves: [false, true, true, true] }] }, ['slowbro'])
  const result = run('coverage')
  expect(result.unchanged).toBe('noGain')
  expect(result.plans).toEqual(plans)
  expect(result.plans[0].slots[0].moves[0].name).toBe(team[0].moves[0].name)
})

it('rechecks survival at full HP, accounting for a Sash even if the raw hit exceeds 100%', () => {
  const { team, data, start } = setup()
  team[0].heldItem = named('shell-bell')
  data.items.push(team[0].heldItem)
  data.opponents.garchomp.moves = [{ name: 'dragon-claw', type: 'dragon', category: 'PHYSICAL', power: 350 }]
  const { plans, run } = start({ slots: [team[0], null, null, null, null, null] }, ['garchomp'])
  expect(plans[0].issues.length).toBeLessThanOrEqual(3)
  expect(plans[0].issues.map(i => i.severity)).toEqual(plans[0].issues.map(i => i.severity).sort((a, b) => b - a))
  const result = run('tank')
  expect(result.change.after).toBeGreaterThan(result.change.issue.before)
  expect(result.change.details[0].incoming.max).toBeGreaterThanOrEqual(100)
  expect(result.plans[0].slots[result.change.slot].heldItem.name).toBe('focus-sash')
})

it('adds Air Balloon only for an actual improvement and reports its slot without a made-up duel', () => {
  const { data, start } = setup()
  data.roster.forEach(p => { p.types = ['electric'] })
  data.items.push(named('air-balloon'))
  data.opponents = {}
  const { run } = start()
  const result = run('exposed')
  expect(result.change).toMatchObject({ kind: 'item', issue: { type: 'ground' }, after: 1, total: 0, details: [] })
  expect(result.plans[0].slots[result.change.slot].heldItem.name).toBe('air-balloon')
})

it('repeats the same verified improvement with a shuffled move catalog', () => {
  const { data, start } = setup()
  data.roster.forEach(p => { p.types = ['normal'] })
  data.moves.garchomp.push(...['brick-break', 'drain-punch'].map(name =>
    ({ name, type: 'fighting', category: 'PHYSICAL', power: 75 })))
  const run = () => start({}, ['slowbro']).run('coverage')
  const first = run()
  expect(first.change.kind).toBe('move')
  data.moves.garchomp.reverse()
  expect(run()).toEqual(first)
})
