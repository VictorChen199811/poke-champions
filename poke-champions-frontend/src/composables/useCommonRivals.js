import { computed, ref, shallowRef, watch } from 'vue'
import { isOpggMetaSource } from '../api/vgcMeta'
import { buildPokemonByLimitlessSlugMap } from '../utils/limitlessSpeciesId'
import { useVgcMetaCached } from './useVgcMetaCached'

const format = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'

// A null mode keeps the picker idle until it is opened.
export function useCommonRivals(roster, mode) {
  const ranked = isOpggMetaSource()
  const { fetchSnapshot } = useVgcMetaCached()
  const snapshot = shallowRef(null)
  const loading = ref(false)
  const retry = ref(0)
  const source = ref('')
  const supported = computed(() => !!mode.value && (ranked || mode.value === 'double'))

  watch([mode, retry], async ([battleMode, attempt], [, previousAttempt], cleanup) => {
    let live = true
    cleanup(() => { live = false })
    snapshot.value = null
    source.value = ''
    loading.value = supported.value
    if (!loading.value) return
    try {
      const data = await fetchSnapshot(ranked ? { battleMode } : { format }, { refresh: attempt > previousAttempt })
      if (!live) return
      snapshot.value = data
      source.value = data?.sourceLabel || (ranked ? '' : 'Limitless')
    } catch {
      // Keep manual selection available when the ranking service is offline.
    } finally {
      if (live) loading.value = false
    }
  }, { immediate: true })

  const ranks = computed(() => {
    const data = snapshot.value
    const rows = ranked ? data?.speciesRankings : data?.speciesBring
    const result = new Map()
    if (!Array.isArray(rows)) return result
    const byId = buildPokemonByLimitlessSlugMap(roster.value)
    const sorted = rows.filter(row => ranked ? row?.rank > 0 : row?.bringRate != null)
      .sort((a, b) => ranked ? a.rank - b.rank : b.bringRate - a.bringRate)
    for (const [index, row] of sorted.entries()) {
      const p = byId.get(row.speciesId?.toLowerCase())
      if (!p || result.has(p)) continue
      result.set(p, ranked ? row.rank : index + 1)
      if (result.size === 12) break
    }
    return result
  })
  const suggestions = computed(() => [...ranks.value.keys()])
  const noRank = computed(() => supported.value && !loading.value && !ranks.value.size)
  return { ranked, suggestions, ranks, source, loading, retry, noRank }
}
