import { computed, ref, shallowRef, watch } from 'vue'
import { fetchMetaRollSpecies, isOpggMetaSource, normalizeBattleMode } from '../api/vgcMeta'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { useVgcMetaCached } from './useVgcMetaCached'
import { buildPokemonByLimitlessSlugMap, limitlessSpeciesIdFromPokemon } from '../utils/limitlessSpeciesId'
import { getItemLookupMap } from '../utils/itemCatalog'
import { getAbilityLookupMap } from '../utils/abilityCatalog'
import { getMoveLookupMap } from '../utils/moveCatalog'
import { isMega, moveSlug } from '../utils/damageInputs'
import { attackChoices, quickProfile } from '../utils/quickDamage'

const format = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'
const ranked = isOpggMetaSource()
const speciesId = limitlessSpeciesIdFromPokemon

// Page-local promises coalesce repeated picks and mirror matches. Failed requests can be retried.
function memo(load) {
  const cache = new Map()
  return key => {
    if (!cache.has(key)) cache.set(key, load(key).catch(error => {
      cache.delete(key)
      throw error
    }))
    return cache.get(key)
  }
}

export function useQuickDamage(props, attack, team, targets) {
  const { fetchSnapshot, fetchSpeciesBatch } = useVgcMetaCached()
  const rollFor = memo(fetchMetaRollSpecies)
  const movesFor = memo(async name => (await pokemonRosterApi.getPokemonMoves(name)).data)
  const abilityFor = memo(async name => (await pokemonRosterApi.getPokemonAbilities(name)).data?.[0])
  const mode = computed(() => normalizeBattleMode(props.field.format))
  const roster = computed(() => buildPokemonByLimitlessSlugMap(props.roster))
  const suggestions = shallowRef([])
  const source = ref('')
  const retry = ref(0)
  const noRank = ref(false)
  const busy = ref(false)
  const partial = ref(false)
  const current = shallowRef(null)

  watch([mode, retry], async ([battleMode], _, cleanup) => {
    let live = true
    cleanup(() => { live = false })
    suggestions.value = []
    noRank.value = false
    source.value = ''
    if (!ranked && battleMode === 'single') return
    try {
      const snap = await fetchSnapshot(ranked ? { battleMode } : { format })
      if (!live) return
      source.value = snap?.sourceLabel || (ranked ? '' : 'Limitless')
      const rows = ranked ? snap?.speciesRankings : snap?.speciesBring
      const sorted = [...(rows || [])].sort((a, b) => ranked ? a.rank - b.rank : b.bringRate - a.bringRate)
      suggestions.value = sorted.map(row => roster.value.get(row.speciesId?.toLowerCase())).filter(Boolean).slice(0, 12)
      noRank.value = !suggestions.value.length
    } catch { if (live) noRank.value = true }
  }, { immediate: true })

  watch([attack, team, targets, mode, retry], async ([pokemon, member, opponents, battleMode], _, cleanup) => {
    let live = true
    cleanup(() => { live = false })
    current.value = null
    partial.value = false
    const picks = [pokemon, ...opponents].filter(Boolean)
    busy.value = !!picks.length
    if (!picks.length) return
    const ids = [...new Set(picks.map(speciesId))]
    const useRank = ranked || battleMode === 'double'
    const optional = promise => promise.catch(() => null)
    try {
      const [batch, rolls, abilities, moves, itemMap, abilityMap, moveMap] = await Promise.all([
        useRank ? optional(fetchSpeciesBatch({
          format, battleMode, speciesIds: ids, topMoves: 12, topItems: 1, topAbilities: 1,
        })) : null,
        Promise.all(ids.map(id => battleMode === 'double' ? optional(rollFor(id)) : null)),
        Promise.all(picks.map(p => isMega(p) ? optional(abilityFor(p.apiName)) : null)),
        pokemon ? optional(movesFor(pokemon.apiName)) : [],
        optional(getItemLookupMap()), optional(getAbilityLookupMap()), optional(getMoveLookupMap()),
      ])
      if (!live) return
      const rows = new Map((batch?.species || []).map(r => [r.speciesId.toLowerCase(), r]))
      if (batch?.sourceLabel) source.value = batch.sourceLabel
      partial.value = !batch || !moves || ids.some(id => !rows.get(id)?.moves?.length)
      function profile(p, side, teamMember) {
        if (!p) return null
        const id = speciesId(p)
        return quickProfile({
          pokemon: p, team: teamMember, side, row: rows.get(id), roll: rolls[ids.indexOf(id)],
          megaAbility: abilities[picks.indexOf(p)], itemMap, abilityMap, moveMap,
        })
      }
      const attacker = profile(pokemon, 'attacker', member)
      const options = attackChoices(moves || [], attacker?.popular)
      current.value = { attacker, learnset: moves || [], targets: opponents.map(p => profile(p, 'defender')), ...options }
    } catch {
      if (live) partial.value = true
    } finally {
      if (live) busy.value = false
    }
  }, { immediate: true })

  const chosen = ref('')
  watch([attack, team, mode], () => { chosen.value = '' })
  const choices = computed(() => current.value?.choices || [])
  const selected = computed(() => choices.value.find(m => moveSlug(m) === chosen.value) || choices.value[0])
  const shortlist = computed(() => {
    const list = choices.value.slice(0, Math.min(4, current.value?.count || 4))
    if (selected.value && !list.includes(selected.value)) return [selected.value, ...list.slice(0, 3)]
    return list
  })
  return { suggestions, noRank, busy, partial, retry, current, choices, chosen, selected, shortlist, source }
}
