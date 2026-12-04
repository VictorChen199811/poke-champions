import { rosterClient } from './client'
import { cachedRequest } from './cache'

export const seasonRosterApi = {
  getSeasonPokemon: (seasonId) =>
    cachedRequest(`roster:season:${seasonId}`, () => rosterClient.get(`/seasons/${seasonId}/pokemon`)),
  getSeasonMegaPokemon: (seasonId) => rosterClient.get(`/seasons/${seasonId}/pokemon/mega`),
}
