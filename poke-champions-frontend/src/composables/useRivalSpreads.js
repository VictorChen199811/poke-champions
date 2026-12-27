import { shallowReactive, watch } from 'vue'
import { fetchMetaRollSpecies } from '../api/vgcMeta'
import { commonRivalProfile } from '../utils/buildGoals'
import { limitlessSpeciesIdFromPokemon } from '../utils/limitlessSpeciesId'

export function useRivalSpreads(suggestions) {
  const profiles = shallowReactive(new Map())
  watch(suggestions, (list, _, cleanup) => {
    profiles.clear()
    let live = true
    cleanup(() => { live = false })
    const queue = list.values()
    // The API serves one species at a time. Show each result as it arrives.
    async function loadNext() {
      while (live) {
        const { value: pokemon, done } = queue.next()
        if (done) return
        const roll = await fetchMetaRollSpecies(limitlessSpeciesIdFromPokemon(pokemon)).catch(() => null)
        if (live) profiles.set(pokemon.apiName, commonRivalProfile(pokemon, roll))
      }
    }
    for (let i = 0; i < Math.min(4, list.length); i++) loadNext()
  }, { immediate: true })
  return profiles
}
