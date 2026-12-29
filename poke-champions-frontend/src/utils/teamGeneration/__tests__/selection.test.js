import { expect, it } from 'vitest'
import { selectPlans } from '../selection'
import { compareLocalLineups } from '../../teamComparison'
import { fixture } from './fixture'

function plan(pair, balanced, offense = 0, counter = 0, key = pair, completeness = 6) {
  const species = ['1', '2', '3', '4', ...pair].sort().join('|')
  return { species, key, completeness, scores: { balanced, offense, counter }, evidence: { matchup: { total: 20 } } }
}

it('optimizes each direction without losing sets in the species deduplication', () => {
  const plans = [
    plan('ab', 95), plan('cd', 94, 50), plan('dc', 80, 95), plan('ef', 92, 81, 25), plan('gh', 30, 50, 90),
  ]
  const result = selectPlans(plans)
  expect(result.map(p => [p.direction, p.key])).toEqual([
    ['balanced', 'ab'], ['offense', 'dc'], ['counter', 'gh'],
  ])
  expect(selectPlans(plans.reverse())).toEqual(result)
})

it('finds the only fully separated trio even when the highest score blocks it', () => {
  const plans = [plan('ab', 100), plan('ac', 95), plan('bd', 93, 92), plan('ef', 82, 85, 92)]
  expect(selectPlans(plans).map(p => p.key)).toEqual(['ac', 'bd', 'ef'])
})

it('relaxes as few pairs as possible without inventing variants', () => {
  const plans = [plan('ab', 90), plan('ac', 80, 90), plan('ad', 85, 75, 90), plan('ef', 75)]
  expect(selectPlans(plans).map(p => p.key)).toEqual(['ab', 'ac', 'ef'])
  expect(selectPlans([])).toEqual([])
  expect(selectPlans([plan('ab', 80), plan('ba', 70)])).toHaveLength(1)
  expect(selectPlans([plan('ab', 80), plan('ba', 70), plan('ac', 90)])).toHaveLength(2)
})

it('breaks ties by available data, species and configuration and drops the counter label without duels', () => {
  const plans = [plan('ab', 90, 0, 0, 'a', 5), plan('ef', 90), plan('cd', 90, 0, 0, 'z'), plan('dc', 90, 0, 0, 'x')]
  for (const p of plans) p.evidence.matchup.total = 0
  const result = selectPlans(plans)
  expect(result.map(p => p.key)).toEqual(['x', 'ef', 'a'])
  expect(result[2].direction).toBe('alternative')
  expect(selectPlans(plans.reverse())).toEqual(result)
})

it('compares effective types, preserves core positions and groups forms by species', () => {
  const { team, data } = fixture()
  const two = structuredClone(team)
  two[4].pokemon = data.roster.find(p => p.apiName === 'slowbro-galar')
  two[5].pokemon = { ...team[5].pokemon, nationalDexNumber: 2500, apiName: 'different' }
  const display = m => m.pokemon.apiName === 'charizard'
    ? data.roster.find(p => p.apiName === 'charizard-mega-x') : m.pokemon
  const copy = structuredClone([team, two])
  const [a, b] = compareLocalLineups([team, two], team.map((m, i) => i < 4 ? m : null), display)
  expect(a.added.map(m => [m.slot, m.count])).toEqual([[4, 2], [5, 1]])
  expect(a.added[1].display.apiName).toBe('charizard-mega-x')
  expect(a.weaknesses).not.toEqual(b.weaknesses)
  expect(a.coverage).toContain('fire')
  expect([team, two]).toEqual(copy)
})
