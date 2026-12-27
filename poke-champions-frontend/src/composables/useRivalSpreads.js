import { shallowReactive, watch } from 'vue'
import { fetchMetaRollSpecies } from '../api/vgcMeta'
import { commonRivalProfile } from '../utils/buildGoals'
import { limitlessSpeciesIdFromPokemon } from '../utils/limitlessSpeciesId'

export function useRivalSpreads(suggestions, mode) {
  const profiles = shallowReactive(new Map())
  watch([suggestions, mode], ([list, battleMode], _, cleanup) => {
    profiles.clear()
    if (!battleMode) return
    let live = true
    cleanup(() => { live = false })
    const queue = list.values()
    // The API serves one species at a time. Show each result as it arrives.
    async function loadNext() {
      while (live) {
        const { value: pokemon, done } = queue.next()
        if (done) return
        const roll = battleMode === 'double'
          ? await fetchMetaRollSpecies(limitlessSpeciesIdFromPokemon(pokemon)).catch(() => null)
          : null
        if (live) profiles.set(pokemon.apiName, commonRivalProfile(pokemon, roll))
      }
    }
    for (let i = 0; i < Math.min(4, list.length); i++) loadNext()
  }, { immediate: true })
  return profiles
}
