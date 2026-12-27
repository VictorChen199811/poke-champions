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

// The planner shares one list across formats. Quick damage still uses the
// active format's ranking directly through useCommonRivals.
export function useSharedRivals(roster, open) {
  const doubles = useCommonRivals(roster, computed(() => open.value ? 'double' : null))
  const singles = useCommonRivals(roster, computed(() => open.value ? 'single' : null))
  const loading = computed(() => doubles.loading.value || singles.loading.value)
  const source = computed(() => [...new Set([doubles.source.value, singles.source.value].filter(Boolean))].join(' · '))
  const missing = computed(() => {
    if (loading.value) return ''
    if (doubles.noRank.value && (singles.noRank.value || !doubles.ranked)) return 'both'
    if (doubles.noRank.value) return 'double'
    if (singles.noRank.value) return 'single'
    return ''
  })
  function retry() {
    if (doubles.noRank.value) doubles.retry.value++
    if (singles.noRank.value) singles.retry.value++
  }

  const suggestions = computed(() => {
    // Wait for both rankings so rows never move under the pointer.
    if (loading.value) return []
    // Both lists resolve aliases against the same roster. In a tie, show
    // the doubles entry first regardless of which request finished first.
    const d = doubles.ranks.value
    const s = singles.ranks.value
    const best = p => Math.min(d.get(p) ?? Infinity, s.get(p) ?? Infinity)
    return [...new Set([...d.keys(), ...s.keys()])].sort((a, b) => best(a) - best(b))
  })
  return {
    suggestions, loading, missing, retry, source,
    doubleRanks: doubles.ranks, singleRanks: singles.ranks, ranked: doubles.ranked,
  }
}
