import { rosterClient } from './client'
import { cachedRequest } from './cache'

export const moveRosterApi = {
  getMoves: () => rosterClient.get('/moves'),
  getMove: (name) => rosterClient.get(`/moves/${name}`),
  getMovesByType: (typeName) => rosterClient.get(`/moves/type/${typeName}`),
  getMovesByCategory: (category) => rosterClient.get(`/moves/category/${category}`),
  getMoveLearners: (name) => cachedRequest(`roster:move-learners:${name}`, () => rosterClient.get(`/moves/${encodeURIComponent(name)}/pokemon`)),
}
