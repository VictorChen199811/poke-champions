import { rosterClient } from './client'

export const typeRosterApi = {
  getTypes: () => rosterClient.get('/types'),
  getTypeEffectiveness: (typeName) => rosterClient.get(`/types/${typeName}/effectiveness`),
}
