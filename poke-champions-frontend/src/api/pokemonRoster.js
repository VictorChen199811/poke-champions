import { rosterClient } from './client'

const POKEMON_LIST_OVERRIDES = {
  'floette-eternal': {
    hp: 74,
    attack: 65,
    defense: 67,
    specialAttack: 125,
    specialDefense: 128,
    speed: 92,
    statsSynced: true,
  },
}

function applyPokemonListOverrides(list) {
  if (!Array.isArray(list)) return list
  return list.map((pokemon) => {
    const apiName = String(pokemon?.apiName || '')
    const override = POKEMON_LIST_OVERRIDES[apiName]
    if (!override) return pokemon
    return { ...pokemon, ...override }
  })
}

export const pokemonRosterApi = {
  getPokemonList: () =>
    rosterClient.get('/pokemon').then((res) => ({
      ...res,
      data: applyPokemonListOverrides(res.data),
    })),
  getMegaPokemon: () => rosterClient.get('/pokemon/mega'),
  getPokemonTypes: (apiName) => rosterClient.get(`/pokemon/${apiName}/types`),
  getPokemonMatchup: (apiName) => rosterClient.get(`/pokemon/${apiName}/matchup`),
  getPokemonMoves: (apiName) => rosterClient.get(`/pokemon/${apiName}/moves`),
  getPokemonAbilities: (apiName) => rosterClient.get(`/pokemon/${apiName}/abilities`),
  getNameMapping: () => rosterClient.get('/name-mapping'),
}
