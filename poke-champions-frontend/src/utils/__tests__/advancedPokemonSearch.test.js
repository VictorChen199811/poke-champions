import { expect, it } from 'vitest'
import { filterPokemonAdvanced, invalidStatRanges, pokemonNameKeys, readPokemonFilters, writePokemonFilters } from '../advancedPokemonSearch'

it('detects each reversed valid stat range without changing the bounds', () => {
  const filters = readPokemonFilters({ hpMin: '150', hpMax: '100', speedMin: '100', speedMax: '100', attackMin: '90' })
  expect(invalidStatRanges(filters)).toEqual(['hp'])
  expect(filters.hpMin).toBe('150')
  expect(filters.hpMax).toBe('100')
  filters.speedMin = 110
  expect(invalidStatRanges(filters)).toEqual(['hp', 'speed'])
  filters.hpMax = ''
  expect(invalidStatRanges(filters)).toEqual(['speed'])
})

const roster = [
  { apiName: 'charizard', displayName: 'Charizard', japaneseName: 'リザードン', nationalDexNumber: 6, types: ['fire', 'flying'], speed: 100, hp: 78, statsSynced: true },
  { apiName: 'talonflame', displayName: 'Talonflame', japaneseName: 'ファイアロー', nationalDexNumber: 663, types: ['fire', 'flying'], speed: 126, hp: 78, statsSynced: true },
  { apiName: 'arcanine', displayName: 'Arcanine', japaneseName: 'ウインディ', nationalDexNumber: 59, types: ['fire'], speed: 95, hp: 90, statsSynced: true },
  { apiName: 'unknown', displayName: 'Unknown', nationalDexNumber: 999, types: ['fire', 'flying'], speed: 0, hp: 0, statsSynced: false },
]

it('combines two types, a move, an ability and a base stat range', () => {
  const filters = readPokemonFilters({ q: 'ふぁいあろー', type: 'fire', type2: 'flying', move: 'tailwind', ability: 'gale-wings', speedMin: '110' })
  const result = filterPokemonAdvanced(roster, filters, new Set(['charizard', 'talonflame']), new Set(['talonflame']))
  expect(result.map((p) => p.apiName)).toEqual(['talonflame'])
})

it('sorts speed consistently and places missing stat data last', () => {
  const filters = readPokemonFilters({ sort: 'speed-desc' })
  expect(filterPokemonAdvanced(roster, filters).map((p) => p.apiName))
    .toEqual(['talonflame', 'charizard', 'arcanine', 'unknown'])
  filters.sort = 'speed-asc'
  expect(filterPokemonAdvanced(roster, filters).map((p) => p.apiName))
    .toEqual(['arcanine', 'charizard', 'talonflame', 'unknown'])
})

it('round trips shareable filters and rejects invalid bounds and duplicate types', () => {
  const filters = readPokemonFilters({ q: 'りざーどん', type: 'fire', type2: 'fire', move: 'tailwind', speedMin: '999', hpMax: '80', sort: 'speed-desc' })
  expect(filters.type2).toBe('')
  expect(filters.speedMin).toBe('')
  expect(writePokemonFilters(filters)).toEqual({ q: 'りざーどん', type: 'fire', move: 'tailwind', hpMax: '80', sort: 'speed-desc' })
  expect(readPokemonFilters(writePokemonFilters(filters))).toEqual(filters)
  filters.speedMin = 110 // Vue number inputs produce a number, not a string.
  expect(writePokemonFilters(filters).speedMin).toBe('110')
})

it('keeps name and dex searches while filtering unset stats', () => {
  expect(filterPokemonAdvanced(roster, readPokemonFilters({ q: 'りざーどん' })).map((p) => p.apiName)).toEqual(['charizard'])
  expect(filterPokemonAdvanced(roster, readPokemonFilters({ q: '#006' })).map((p) => p.apiName)).toEqual(['charizard'])
  expect(filterPokemonAdvanced(roster, readPokemonFilters({ hpMin: '0' })).map((p) => p.apiName))
    .toEqual(['charizard', 'talonflame', 'arcanine'])
})

it('precomputed multilingual names preserve search results and order', () => {
  const keys = new Map(roster.map((pokemon) => [pokemon, pokemonNameKeys(pokemon)]))
  for (const q of ['ふぁいあろー', 'CHAR', '663', '#006', 'fire flying', 'unknown']) {
    const filters = readPokemonFilters({ q })
    expect(filterPokemonAdvanced(roster, filters, null, null, keys))
      .toEqual(filterPokemonAdvanced(roster, filters))
  }
})
