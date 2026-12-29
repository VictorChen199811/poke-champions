import { expect, it, describe } from 'vitest'
import { identifyRoles } from '../roles'
import { matchupScore, scoreTeam, WEIGHTS, weightedScore } from '../scoring'
import { createSnapshot } from '../snapshot'
import { fixture, named } from './fixture'

it('scores eight metrics in every direction and removes only unavailable weights', () => {
  for (const formats of Object.values(WEIGHTS)) {
    for (const weights of Object.values(formats)) {
      expect(Object.keys(weights)).toHaveLength(8)
      expect(Object.values(weights).reduce((sum, w) => sum + w)).toBe(100)
      expect(weightedScore({ matchup: null, roles: 80 }, weights)).toBe(80)
      expect(weightedScore({}, weights)).toBeNull()
    }
  }
  expect(weightedScore({ defense: 100, matchup: 0 }, WEIGHTS.singles.balanced)).toBe(62.5)
  expect(matchupScore([...Array(6).fill(2), ...Array(8).fill(1), ...Array(6).fill(0)]))
    .toEqual({ covered: 14, backup: 6, total: 20, score: 58 })
  expect(matchupScore([]).score).toBeNull()
})

it('derives multiple roles only from the current set', () => {
  const { team } = fixture()
  expect(identifyRoles(team[0])).toEqual({ roles: ['disrupt', 'special', 'speed'], fields: ['tailwind'] })
  expect(identifyRoles(team[1]).roles).toEqual(['physical', 'setup'])
  expect(identifyRoles(team[2]).roles).toContain('pivot')
  expect(identifyRoles(team[4]).roles).toContain('bulk')
  expect(identifyRoles({ moves: [named('follow-me'), named('fake-out')] }).roles).toEqual(['cover', 'disrupt'])
  expect(identifyRoles({ ...team[0], moves: [] })).toEqual({ roles: [], fields: [] })
})

describe.each(['singles', 'doubles'])('%s scoring', format => {
  it('is deterministic with stable opponent denominators and a structured-cloneable result', () => {
    const { team, request, data, snapshot } = fixture(format)
    const first = scoreTeam(request(), snapshot, team)
    data.roster.reverse()
    data.ranking.speciesRankings.reverse()
    const again = scoreTeam(request(), createSnapshot(request(), data), team)
    expect(structuredClone(first)).toEqual(again)
    expect(first.evidence.matchup.total).toBe(6)
    expect(first.evidence.partners).toMatchObject({ samples: 1, matches: 15, pairs: 15 })
    expect(first.metrics.partners).toBeCloseTo(100 / 6)
    expect(first.metrics.usage).toBeCloseTo(50)
    expect(first.metrics.coverage).toBeCloseTo(100 * (6 - first.evidence.gaps.length) / 6)
    expect(first.evidence.links.some(l => l.kind === 'earthquake' && l.to === 2)).toBe(format === 'doubles')
    for (const n of [...Object.values(first.scores), ...Object.values(first.metrics)]) {
      expect(n).toBeGreaterThanOrEqual(0)
      expect(n).toBeLessThanOrEqual(100)
    }
  })

  it('retains measurable metrics without a ranking and never scores illegal teams', () => {
    const { team, request, data } = fixture(format)
    const snap = createSnapshot(request(), { ...data, ranking: null, references: [] })
    const result = scoreTeam(request(), snap, team)
    expect(result.metrics).toMatchObject({ usage: null, partners: null, speed: null, matchup: null, coverage: null })
    expect(result.scores.balanced).toBeGreaterThan(0)
    team[2].moves = []
    expect(scoreTeam(request(), snap, team).scores).toBeNull()
  })
})

it('keeps only distinct same-season, same-format, same-rules references', () => {
  const { data, request } = fixture()
  const ref = data.references[0]
  data.references.push({ ...ref, species: [...ref.species].reverse() }, { ...ref, season: 'M8' },
    { ...ref, format: 'singles' }, { ...ref, rulesVersion: 'M-C' }, { ...ref, season: null })
  expect(createSnapshot(request(), data).sample).toHaveLength(1)
  expect(createSnapshot(request(), { ...data, season: null, ranking: null }).sample).toHaveLength(0)
})

it('keeps type coverage separate from missing builds and status-only opponents', () => {
  const { team, data, request } = fixture()
  delete data.opponents.charizard
  data.opponents.whimsicott.moves = [data.moves.whimsicott[0]]
  const snap = createSnapshot(request(), data)
  const { evidence } = scoreTeam(request(), snap, team)
  expect(evidence.targets).toBe(6)
  expect(evidence.matchup.total).toBe(4)
  expect(evidence.missing).toEqual([
    { id: 'charizard', reason: 'missingProfile' }, { id: 'whimsicott', reason: 'missingAttack' },
  ])
})

it('does not pass off tournament bring rate as ranking or as singles evidence', () => {
  const { request, data, team } = fixture()
  data.ranking = { speciesBring: team.map(m => ({ speciesId: m.pokemon.apiName, bringRate: 0.25 })) }
  const snapshot = createSnapshot(request(), data)
  expect(scoreTeam(request(), snapshot, team).metrics.usage).toBe(25)
  expect(() => createSnapshot(request({ format: 'singles' }), { ...data, format: 'singles' })).toThrow('rankingMismatch')
})

it.each(['tailwind', 'trick-room', 'rain'])('requires a usable %s pair for a specified strategy', tactic => {
  const { request, snapshot, team } = fixture()
  if (tactic === 'trick-room') {
    // Slowbro sets the room. The original max-speed allies cannot exploit it.
    expect(scoreTeam(request({ tactic }), snapshot, team).scores).toBeNull()
    team[2].nature = 'quiet'
    team[2].statPoints = { ...team[2].statPoints, hp: 32, defense: 2, speed: 0 }
  }
  const result = scoreTeam(request({ tactic }), snapshot, team)
  expect(result.validation.ready).toBe(true)
  expect(result.evidence.links.some(l => l.kind === tactic)).toBe(true)
})

it('reports incompatible tactics instead of silently returning an automatic team', () => {
  const { request, snapshot, team } = fixture()
  const result = scoreTeam(request({ tactic: 'snow' }), snapshot, team)
  expect(result).toMatchObject({ scores: null, validation: { ready: false, errors: [{ code: 'missingTacticPair' }] } })
})

it('isolates the evaluation from refreshed data and drops incomplete opponent configurations', () => {
  const { data, request, team } = fixture()
  data.opponents.charizard.ability = null
  const snap = createSnapshot(request(), data)
  data.roster[0].speed = 999
  data.moves.whimsicott.length = 0
  const result = scoreTeam(request(), snap, team)
  expect(result.validation.members[0].pokemon.speed).toBe(116)
  expect(result.evidence.matchup.total).toBe(5)
  expect(result.evidence.missing).toEqual([{ id: 'charizard', reason: 'missingProfile' }])
})

it.each(['singles','doubles'])('checks all eight denominators and weighted scores for %s', format => {
  const { request, snapshot, team } = fixture(format)
  const { metrics, evidence: e, scores } = scoreTeam(request(), snapshot, team)
  const linked = new Set(e.links.flatMap(l => [l.from, l.to]))
  expect(metrics.defense).toBeCloseTo(100 * (18 - e.exposed - (e.shared + e.quad) / 2) / 18)
  expect(metrics.synergy).toBeCloseTo(100 * (linked.size - e.clashes.length / 2) / 6)
  expect(metrics.roles).toBeCloseTo(100 * (6 - e.absent.length) / 6)
  expect(metrics.coverage).toBeCloseTo(100 * (6 - e.gaps.length) / 6)
  expect(metrics.partners).toBeCloseTo(100 * 15 / (15 * (1 + 5)))
  expect(metrics.speed).toBeCloseTo(100 * e.opponents.filter(o => o.faster.length).length / 6)
  expect(metrics.matchup).toBeCloseTo(100 * (0.7 * e.matchup.covered + 0.3 * e.matchup.backup) / 6)
  expect(metrics.usage).toBeCloseTo(50)
  for (const [direction, weights] of Object.entries(WEIGHTS[format])) {
    const sum = Object.entries(weights).reduce((n, [k, w]) => n + w * metrics[k], 0)
    expect(scores[direction]).toBe(Math.round(sum) / 100)
  }
})

it('fixes the first 20 known species including missing builds and resolves ranking ties deterministically', () => {
  const { request, data, team } = fixture()
  const rows = data.ranking.speciesRankings
  rows.push({ rank: 1, speciesId: 'unknown' }, { rank: 7, speciesId: 'slowbro-galar' })
  for (let i = 0; i < 18; i++) {
    const apiName = 'other' + String(i).padStart(2, '0')
    data.roster.push({ ...team[0].pokemon, apiName, nationalDexNumber: 3000 + i })
    rows.push({ rank: 8, speciesId: apiName })
  }
  const snap = createSnapshot(request(), data)
  expect(snap.leaders).toHaveLength(20)
  expect(new Set(snap.leaders.map(e => e.pokemon.nationalDexNumber)).size).toBe(20)
  expect(snap.missing).toHaveLength(14)
  rows.reverse()
  expect(createSnapshot(request(), data).leaders).toEqual(snap.leaders)
})
