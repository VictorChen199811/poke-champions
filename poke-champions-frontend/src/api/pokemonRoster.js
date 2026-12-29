import { rosterClient } from './client'
import { cachedRequest } from './cache'
import { applyPokemonListOverrides } from '../data/pokemonRosterOverrides.js'

export const pokemonRosterApi = {
  getPokemonList: ({ fresh = false } = {}) =>
    (fresh ? rosterClient.get('/pokemon') : cachedRequest('roster:pokemon', () => rosterClient.get('/pokemon'))).then((res) => ({
      ...res,
      data: applyPokemonListOverrides(res.data),
    })),
  getDetailsBatch: ({ fresh = false } = {}) => {
    const load = () => rosterClient.get('/pokemon/details', { timeout: 60000 })
    return fresh ? load() : cachedRequest('roster:details', load)
  },
  getMegaPokemon: () => rosterClient.get('/pokemon/mega'),
  getPokemonTypes: (apiName) => rosterClient.get(`/pokemon/${apiName}/types`),
  getPokemonMatchup: (apiName) => rosterClient.get(`/pokemon/${apiName}/matchup`),
  getPokemonMoves: (apiName) => rosterClient.get(`/pokemon/${apiName}/moves`),
  getPokemonAbilities: (apiName) => rosterClient.get(`/pokemon/${apiName}/abilities`),
  getNameMapping: () => rosterClient.get('/name-mapping'),
  getSearchOptions: () => cachedRequest('roster:pokemon-search-options', () => rosterClient.get('/pokemon/search-options')),
  getAbilityPokemon: (name) => cachedRequest(`roster:ability-pokemon:${name}`, () => rosterClient.get(`/abilities/${encodeURIComponent(name)}/pokemon`)),
}
