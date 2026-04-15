import { rosterClient } from './client'

export const abilityRosterApi = {
  getAbilities: () => rosterClient.get('/abilities'),
  getAbility: (name) => rosterClient.get(`/abilities/${name}`),
}
