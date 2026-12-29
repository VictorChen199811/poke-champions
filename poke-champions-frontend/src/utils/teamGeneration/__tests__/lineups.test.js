import { describe, expect, it, vi } from 'vitest'
import { fixture } from './fixture'
import { analyzeMatchups } from '../../battleMatchup'
import { createSnapshot } from '../snapshot'
import { generateTeams } from '../search'
import { advisePlans, legalSelections, opponentsFor } from '../lineups'
import { createGenerationSession } from '../session'
import { validSelection, validateCompleteTeam, validateTeam } from '../validation'

describe.each([['singles', 60, 1], ['doubles', 90, 2]])('%s selections', (format, total, leads) => {
  it('enumerates unique splits, with no estimated fallback even for an impossible item clause', () => {
    const { team, snapshot } = fixture(format)
    const { members } = validateCompleteTeam(snapshot, team)
    const options = legalSelections(format, members)
    expect(new Set(options.map(o => [...o.lead, ...o.back].join(','))).size).toBe(total)
    expect(options.every(o => o.lead.length === leads && o.back.length === 2)).toBe(true)
    for (const m of members) m.heldItem = team[0].heldItem
    expect(legalSelections(format, members)).toEqual([])
  })

  it('deduplicates complete legal references and ignores stale, incomplete and cross-format sheets', () => {
    const { team, data, request } = fixture(format)
    const row = { ...data.references[0], slots: team }
    data.references = [row, { ...row, slots: team.slice().reverse() }, { ...row, season: 'old' },
      { ...row, rulesVersion: 'old' }, { ...row, format: 'other' }, { ...row, expired: true }]
    const r = request()
    const sample = () => opponentsFor(createSnapshot(r, data))
    expect(sample().source).toBe('reference')
    expect(sample().groups).toHaveLength(1)
    const [plan] = generateTeams(r, data).plans
    expect(plan.advice.count).toBe(1)
    data.references.reverse()
    expect(generateTeams(r, data).plans[0].advice).toEqual(plan.advice)
    team[0].moves.pop()
    expect(sample().source).toBe('popular')
    data.opponents = {}
    const [offline] = generateTeams(r, data).plans
    expect(offline.advice.source).toBe('roles')
    expect(offline.advice).not.toHaveProperty('average')
    expect(offline.advice).not.toHaveProperty('turn')
    expect(offline.advice.swaps.length).toBeGreaterThan(0)
  })

  it('keeps all six slots and previous picks when recomputing, even after a serialization round trip', () => {
    const { data, request } = fixture(format)
    const r = request({ megaSlots: 2 })
    const snapshot = createSnapshot(r, data)
    const { plans } = generateTeams(r, data)
    const saved = structuredClone(plans)
    const retry = advisePlans(r, snapshot, plans, ['charizard', 'pelipper'])
    expect(plans).toEqual(saved)
    expect(retry).toHaveLength(1)
    const [p] = retry
    expect(p.slots).toEqual(plans[0].slots)
    expect(p.advice.foes.map(m => m.pokemon.apiName)).toEqual(['charizard', 'pelipper'])
    expect(p.advice.source).toBe('specified')
    expect(p.advice.worst).toBeLessThanOrEqual(p.advice.average)
    expect(p.advice.legal).toBeLessThan(total)
    const { members } = validateTeam(r, snapshot, p.slots)
    for (const o of [p.selection, ...p.advice.swaps]) {
      expect(o.lead).toHaveLength(leads)
      expect(validSelection(format, members, [...o.lead, ...o.back])).toBe(true)
    }
    expect(structuredClone(retry)).toEqual(retry)
  })
})

it('offers a legal substitution for every missing core in a five-core team', () => {
  const { team, data, request } = fixture('singles')
  const r = request({ slots: [...team.slice(0, 5), null] })
  const [plan] = generateTeams(r, data).plans
  const selected = [...plan.selection.lead, ...plan.selection.back]
  const missing = [0, 1, 2, 3, 4].filter(i => !selected.includes(i))
  expect(plan.advice.swaps.map(a => a.add)).toEqual(missing)
  for (const swap of plan.advice.swaps) {
    expect(swap.code).toBe('core')
    expect([...swap.lead, ...swap.back]).toContain(swap.add)
    expect(selected).toContain(swap.drop)
  }
})

it('only estimates an unranked opponent on explicit request, from the local learnset', () => {
  const { data, request } = fixture()
  data.opponents = {}
  const snapshot = createSnapshot(request(), data)
  const get = names => opponentsFor(snapshot, names)
  expect(get([]).source).toBe('roles')
  const [[p]] = get(['pelipper']).groups
  expect(p.source).toBe('learnset')
  expect(p.box.item).toBeFalsy()
  for (const move of p.member.moves) expect(data.moves.pelipper).toContainEqual(move)
  expect(() => get(['pelipper', 'pelipper'])).toThrow('invalidOpponent')
  expect(() => get(['unknown'])).toThrow('invalidOpponent')
})

it('does not reload the dataset or send opponents to the API when recalculating', async () => {
  const forGeneration = vi.fn()
  const worker = { postMessage: vi.fn(), terminate: vi.fn() }
  const session = createGenerationSession({ forGeneration }, () => worker)
  const input = { data: {}, plans: [], names: ['garchomp'] }
  const job = session.start({}, 3, undefined, input)
  await Promise.resolve()
  expect(forGeneration).not.toHaveBeenCalled()
  expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining(input))
  session.cancel()
  expect(await job).toBeNull()
})

it('uses the same placeholders in all three languages', async () => {
  const translations = await Promise.all(['zh-TW', 'en', 'ja'].map(l => import('../../../i18n/locales/' + l + '.json')))
  const keys = l => Object.fromEntries(Object.entries(l.default.generation.advice)
    .map(([key, value]) => [key, (value.match(/\{\w+\}/g) || []).sort()]))
  for (const other of translations.slice(1)) expect(keys(other)).toEqual(keys(translations[0]))
})

it('evaluates distinct six-member sheets separately with equal weight for each team', () => {
  const { team, data, request } = fixture('singles')
  const r = request()
  const plans = generateTeams(r, data).plans
  const substitute = structuredClone(team[5])
  substitute.pokemon = { ...substitute.pokemon, apiName: 'extra', nationalDexNumber: 999, types: ['ice'], speed: 40 }
  data.roster.push(substitute.pokemon)
  data.moves.extra = substitute.moves
  data.abilities.extra = [substitute.ability]
  const rows = [team, [...team.slice(0, 5), substitute]].map(slots => ({
    format: 'singles', slots, species: slots.map(m => m.pokemon.apiName),
  }))
  const evaluate = references => advisePlans(r, createSnapshot(r, { ...data, references }), plans)[0]
  const combined = evaluate(rows)
  expect(combined.advice.count).toBe(2)
  expect(combined).toEqual(evaluate(rows.slice().reverse()))
  const myTeam = validateTeam(r, createSnapshot(r, data), combined.slots).members
    .map(m => ({ ...m, pokemon: m.display }))
  const { lead, back } = combined.selection
  const values = rows.flatMap(({ slots }) => {
    const analysis = analyzeMatchups({ format: 'singles', myTeam, opponentTeam: slots, knownOpponents: true })
    return slots.map((_, k) => {
      const score = i => analysis.rows[i].duels[k].score
      return 0.4 * score(lead[0]) + 0.6 * Math.max(...[...lead, ...back].map(score))
    })
  })
  expect(combined.advice.average).toBeCloseTo(values.reduce((a, b) => a + b) / 12)
  expect(combined.advice.worst).toBeCloseTo(Math.min(...values))
})
