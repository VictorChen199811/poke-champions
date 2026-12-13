import { ref, onMounted, watch } from 'vue'
import { pokemonRosterApi } from '../api/pokemonRoster'
import {
  buildMegaCandidatesByDex, resolveEffectivePokemon, isMegaPokemon, resolveTypesFromPayload,
} from '../utils/battleRules'

/**
 * 和組隊建構器一致：持有 Mega 石的成員，以 Mega 後的屬性計算。
 * @param {() => Array} getMembers 回傳成員陣列（含 pokemon / heldItem / types）
 */
export function useMegaEffectiveTypes(getMembers) {
  const megaByDex = ref(new Map())
  const effectiveTypesCache = ref(new Map())

  onMounted(async () => {
    try {
      const res = await pokemonRosterApi.getPokemonList()
      megaByDex.value = buildMegaCandidatesByDex(res.data || [])
    } catch (e) {
      console.error('載入名冊失敗，Mega 屬性改用原型', e)
    }
  })

  function effectiveOf(member) {
    return resolveEffectivePokemon(member, megaByDex.value) || member.pokemon
  }

  async function ensureEffectiveTypes(apiName) {
    const key = String(apiName || '').toLowerCase()
    if (!key || effectiveTypesCache.value.has(key)) return
    effectiveTypesCache.value.set(key, [])
    try {
      const res = await pokemonRosterApi.getPokemonTypes(apiName)
      const next = new Map(effectiveTypesCache.value)
      next.set(key, resolveTypesFromPayload(res?.data))
      effectiveTypesCache.value = next
    } catch (e) {
      console.error('載入 Mega 屬性失敗', e)
    }
  }

  function effectiveTypesOf(member) {
    const eff = effectiveOf(member)
    if (!eff || eff === member.pokemon || !isMegaPokemon(eff)) return member.types || []
    const cached = effectiveTypesCache.value.get(String(eff.apiName || '').toLowerCase())
    if (cached?.length) return cached
    const fromPayload = resolveTypesFromPayload(eff)
    return fromPayload.length ? fromPayload : (member.types || [])
  }

  watch(
    () => (getMembers() || []).map((m) => (m?.pokemon ? effectiveOf(m)?.apiName : null)),
    (names) => {
      ;(getMembers() || []).forEach((m, idx) => {
        const eff = m?.pokemon ? effectiveOf(m) : null
        if (eff && isMegaPokemon(eff) && !isMegaPokemon(m.pokemon)) void ensureEffectiveTypes(names[idx])
      })
    },
    { immediate: true },
  )

  /** 持有對應 Mega 石時回傳 Mega 後的寶可夢，否則回傳原本的 */
  function effectivePokemonOf(member) {
    return member?.pokemon ? effectiveOf(member) : null
  }

  return { effectiveTypesOf, effectivePokemonOf }
}
