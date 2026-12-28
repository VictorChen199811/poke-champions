import { computed, ref, shallowRef, watch } from 'vue'
import { fetchMetaRollSpecies, fetchSinglesSpreads, METAROLL_SOURCE, SMOGON_SOURCE } from '../api/vgcMeta'
import { commonNatures, commonSpreads } from '../utils/metaRollSpreads'

// 性格與配點共用同一份資料；換成員、換賽制時同步清空，避免顯示前一筆統計。
export function useBuilderUsage(speciesId, battleMode) {
  const data = shallowRef(null)
  const status = ref('')
  const attempt = ref(0)
  const singles = computed(() => battleMode.value === 'single')
  const source = computed(() => singles.value ? SMOGON_SOURCE : METAROLL_SOURCE)
  const natures = computed(() => commonNatures(data.value))
  const spreads = computed(() => commonSpreads(data.value))

  watch([speciesId, singles, attempt], async ([id, isSingle], _, onCleanup) => {
    let live = true
    onCleanup(() => { live = false })
    data.value = null
    status.value = ''
    if (!id) return
    status.value = 'loading'
    try {
      const result = await (isSingle ? fetchSinglesSpreads : fetchMetaRollSpecies)(id)
      if (!live) return
      data.value = result
      status.value = ''
    } catch {
      if (live) status.value = 'loadError'
    }
  }, { immediate: true })

  return { natures, spreads, source, status, retry: () => { attempt.value++ } }
}
