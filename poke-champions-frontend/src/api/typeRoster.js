import { rosterClient } from './client'
import { cachedRequest } from './cache'

export const typeRosterApi = {
  getTypes: () => cachedRequest('roster:types', () => rosterClient.get('/types')),
  getTypeEffectiveness: (typeName) => rosterClient.get(`/types/${typeName}/effectiveness`),
}
