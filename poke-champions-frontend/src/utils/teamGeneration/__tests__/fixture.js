// Small, closed roster for deterministic rule tests. Only the listed moves,
// abilities and items are valid in this fixture, independent of live rankings.
import { createRequest } from '../request'
import { createSnapshot } from '../snapshot'

export const named = name => ({ name })
export const points = { hp: 2, attack: 0, defense: 0, specialAttack: 32, specialDefense: 0, speed: 32 }
const mon = (apiName, nationalDexNumber, types, speed, mega = false) => ({
  apiName, nationalDexNumber, types, speed, mega, hp: 80, attack: 100,
  defense: 80, specialAttack: 100, specialDefense: 80,
})
const special = (name, type, power = 90) => ({ name, type, category: 'SPECIAL', power })
const physical = (name, type, power = 90) => ({ name, type, category: 'PHYSICAL', power })
const status = name => ({ name, type: 'normal', category: 'STATUS', power: null })
const protect = status('protect')
const teamMember = (pokemon, ability, item, moves, statPoints = points) => ({
  pokemon, ability: named(ability), heldItem: named(item), moves, statPoints: { ...statPoints }, nature: 'timid',
})

export function fixture(format = 'doubles') {
  const team = [
    teamMember(mon('whimsicott', 547, ['grass', 'fairy'], 116), 'prankster', 'focus-sash',
      [status('tailwind'), special('moonblast', 'fairy'), status('encore'), protect]),
    teamMember(mon('garchomp', 445, ['dragon', 'ground'], 102), 'rough-skin', 'life-orb',
      [physical('earthquake', 'ground', 100), physical('dragon-claw', 'dragon'), status('swords-dance'), protect],
      { ...points, attack: 32, specialAttack: 0 }),
    teamMember(mon('pelipper', 279, ['water', 'flying'], 65), 'drizzle', 'damp-rock',
      [special('hurricane', 'flying'), special('weather-ball', 'normal'), physical('u-turn', 'bug'), protect]),
    teamMember(mon('kingdra', 230, ['water', 'dragon'], 85), 'swift-swim', 'choice-specs',
      [special('hydro-pump', 'water'), special('dragon-pulse', 'dragon'), special('ice-beam', 'ice'), special('surf', 'water')]),
    teamMember(mon('slowbro', 80, ['water', 'psychic'], 30), 'regenerator', 'leftovers',
      [status('trick-room'), special('psychic', 'psychic'), status('slack-off'), protect],
      { ...points, hp: 32, defense: 32, speed: 0, specialAttack: 2 }),
    teamMember(mon('charizard', 6, ['fire', 'flying'], 100), 'blaze', 'charcoal',
      [special('heat-wave', 'fire'), special('air-slash', 'flying'), special('dragon-pulse', 'dragon'), protect]),
  ]
  const roster = [...team.map(m => m.pokemon),
    mon('garchomp-mega', 445, ['dragon', 'ground'], 92, true),
    mon('charizard-mega-x', 6, ['fire', 'dragon'], 100, true),
    mon('slowbro-galar', 80, ['poison', 'psychic'], 30),
  ]
  const items = [...team.map(m => m.heldItem), ...['garchompite', 'charizardite-x', 'charizardite-y']
    .map(name => ({ name, category: 'MEGA_STONE' }))]
  const moves = Object.fromEntries(team.map(m => [m.pokemon.apiName, m.moves]))
  const abilities = Object.fromEntries(team.map(m => [m.pokemon.apiName, [m.ability]]))
  abilities['garchomp-mega'] = [named('sand-force')]
  abilities['charizard-mega-x'] = [named('tough-claws')]
  const versions = { format, rulesVersion: 'M-D', dataVersion: 'sample-1' }
  const asOf = '2026-12-28T00:00:00Z'
  const ranking = { battleMode: format === 'singles' ? 'single' : 'double', season: 'M9', sourceUpdatedAt: asOf,
    speciesRankings: team.map((m, i) => ({ speciesId: m.pokemon.apiName, rank: i + 1 })) }
  const data = structuredClone({
    ...versions, asOf, season: 'M9', source: 'fixture', roster, items, moves, abilities, ranking,
    opponents: Object.fromEntries(team.map(m => [m.pokemon.apiName, m])),
    references: [{ ...versions, season: 'M9', species: team.map(m => m.pokemon.apiName) }],
  })
  const request = (options = {}) => createRequest({
    ...versions, slots: [team[0], null, null, null, null, null], ...options,
  })
  const snapshot = createSnapshot(request(), data)
  return { team: structuredClone(team), data, request, snapshot }
}
