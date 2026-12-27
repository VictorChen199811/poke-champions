import { computed, ref, shallowRef, watch } from 'vue'
import { useVgcMetaCached } from './useVgcMetaCached'
import { fetchMetaRollSpecies } from '../api/vgcMeta'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getAbilityLookupMap } from '../utils/abilityCatalog'
import { getItemLookupMap } from '../utils/itemCatalog'
import { getMoveLookupMap } from '../utils/moveCatalog'
import { buildMegaCandidatesByDex, isMegaPokemon, resolveEffectivePokemon } from '../utils/battleRules'
import { battleProfile, checkDuel, matchupBonus, usageMember } from '../utils/checkupBattle'
import { recommendPartners } from '../utils/teamCheckup'
import { slugOf } from '../utils/battleMatchup'

const format = import.meta.env.VITE_VGC_META_FORMAT || 'M-D'

export function useCheckupBattle({ enabled, report, roster, meta, focus, slot, mode, retry }) {
  const { fetchSpeciesBatch } = useVgcMetaCached()
  const selectedFoe = ref('')
  const rule = ref('normal')
  const busy = ref(false)
  const data = shallowRef(null)
  const rollCache = new Map()
  const abilityCache = new Map()
  const memo = (cache, id, load) => {
    if (!cache.has(id)) cache.set(id,load(id).catch(() => { cache.delete(id); return null }))
    return cache.get(id)
  }
  watch(mode, () => { selectedFoe.value = '' })
  const foeEntry = computed(() => meta.value.leaders.find(r => r.id === selectedFoe.value) ||
    focus.value.threats[0] || meta.value.leaders[0])
  const shortlist = computed(() => recommendPartners(report.value,roster.value,meta.value,focus.value.type,
    slot.value,{ limit:3 }))
  // The first batch shares the builder's cached top-24 request. The second
  // only fetches ranked candidates outside it. No roster-wide N+1 queries.
  const ids = computed(() => {
    if (!enabled.value || !foeEntry.value) return ''
    const main = meta.value.leaders.map(r => r.id)
    const outside = [...meta.value.byName.values()].filter(e => !main.includes(e.id)).map(e => e.pokemon)
    const extra = recommendPartners(report.value,outside,meta.value,focus.value.type,slot.value,
      {limit:24,distinct:false}).map(row => row.entry.id)
    return main.join(',') + '|' + extra.join(',')
  })
  const megaByDex = computed(() => buildMegaCandidatesByDex(roster.value))

  watch([ids,mode,() => foeEntry.value?.id,retry], ([groups,battleMode,foeId],_,cleanup) => {
    let current = true
    data.value = null
    busy.value = Boolean(groups)
    if (!groups) return
    const timer = setTimeout(async () => {
      const batch = list => list ? fetchSpeciesBatch({
        format,battleMode,speciesIds:list.split(','),topMoves:4,topItems:4,topAbilities:3,
      }).catch(() => null) : null
      const [main, extra] = groups.split('|')
      try {
        const [top, more, moves, abilities, items, roll] = await Promise.all([
          batch(main), batch(extra), getMoveLookupMap(), getAbilityLookupMap(), getItemLookupMap(),
          battleMode === 'double' ? memo(rollCache,foeId,fetchMetaRollSpecies) : null,
        ])
        if (!current || !top) return
        const rows = new Map([...(top.species || []), ...(more?.species || [])]
          .map(row => [row.speciesId.toLowerCase(),row]))
        const catalogs = { moves, abilities, items }
        const entry = foeEntry.value
        const foe = usageMember(entry.pokemon,rows.get(foeId),catalogs,roll)
        foe.display = resolveEffectivePokemon(foe,megaByDex.value)
        if (isMegaPokemon(foe.display)) {
          foe.ability = await memo(abilityCache,foe.display.apiName,async id =>
            (await pokemonRosterApi.getPokemonAbilities(id)).data?.[0] || null)
        }
        if (current) data.value = { rows, catalogs, foe:battleProfile(foe,moves) }
      } catch {
        if (current) data.value = null
      } finally {
        if (current) busy.value = false
      }
    },120)
    cleanup(() => { current = false; clearTimeout(timer) })
  }, { immediate:true })

  const foe = computed(() => data.value?.foe)
  const simulate = profile => checkDuel(profile,foe.value,mode.value,rule.value)
  const teamDuels = computed(() => {
    if (!foe.value) return []
    const byName = new Map(roster.value.map(p => [p.apiName,p]))
    return report.value.team.map(m => {
      const display = m.display || m.pokemon
      return simulate(battleProfile({ ...m, display:byName.get(display.apiName) || display, source:'team' },
        data.value.catalogs.moves))
    })
  })
  const profiles = computed(() => {
    const result = new Map()
    if (!data.value) return result
    const used = new Set(report.value.team.filter(m => m.slotIdx !== slot.value)
      .map(m => slugOf(m.heldItem)).filter(Boolean))
    for (const [name,entry] of meta.value.byName) {
      const row = data.value.rows.get(entry.id)
      if (!row?.moves?.length || isMegaPokemon(entry.pokemon)) continue
      // Recommend regular forms, without borrowing a Mega's stats or
      // duplicating the item of an ally who will remain on the team.
      const member = usageMember(entry.pokemon,row,data.value.catalogs)
      if (used.has(slugOf(member.heldItem)) || isMegaPokemon(resolveEffectivePokemon(member,megaByDex.value))) {
        member.heldItem = null
      }
      const profile = battleProfile(member)
      if (profile?.fighter.moves.length) result.set(name,profile)
    }
    return result
  })
  const options = computed(() => {
    const basic = () => shortlist.value.slice(0,3)
    if (!enabled.value || !foe.value || !foe.value.fighter.moves.length) return basic()
    const results = recommendPartners(report.value,roster.value,meta.value,focus.value.type,slot.value,{
      profiles:profiles.value,
      score(profile,row) {
        const duel = simulate(profile)
        return { duel, adjusted:row.gain + matchupBonus(duel) }
      },
    })
    return results
  })
  return { selectedFoe, rule, busy, foeEntry, foe, teamDuels, options }
}
