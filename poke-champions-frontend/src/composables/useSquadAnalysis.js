import { computed, ref, shallowRef, watch } from 'vue'
import { useVgcMetaCached } from './useVgcMetaCached'
import { pokemonRosterApi } from '../api/pokemonRoster'
import { getAbilityLookupMap } from '../utils/abilityCatalog'
import { getItemLookupMap } from '../utils/itemCatalog'
import { getMoveLookupMap } from '../utils/moveCatalog'
import { buildMegaCandidatesByDex, isMegaPokemon, resolveEffectivePokemon } from '../utils/battleRules'
import { limitlessSpeciesIdFromPokemon } from '../utils/limitlessSpeciesId'
import { battleProfile, usageMember } from '../utils/checkupBattle'
import { analyzeColumn, squadPlans, topSix, withSuggestedMoves } from '../utils/squadAnalysis'

export function useSquadAnalysis(props) {
  const { fetchSpeciesBatch } = useVgcMetaCached()
  const custom = shallowRef(null)
  const fill = ref(false)
  const busy = ref(false)
  const failed = ref(false)
  const data = shallowRef(null)
  const megaAbilities = new Map()
  const leaders = computed(() => props.meta.leaders)
  const entryFor = pokemon => props.meta.byName.get(pokemon.apiName) ||
    { pokemon, id:limitlessSpeciesIdFromPokemon(pokemon) }
  const initial = computed(() => props.opponent?.length
    ? props.opponent.slice(0,6).map((member,index) => ({ pokemon:member.pokemon, preset:index }))
    : topSix(leaders.value))
  const lineup = computed(() => custom.value || initial.value)
  function change(index, pokemon) {
    const next = [...lineup.value]
    if (pokemon) next[index] = entryFor(pokemon)
    else next.splice(index,1)
    custom.value = next
  }
  const byName = computed(() => new Map(props.roster.map(p => [p.apiName,p])))
  const megas = computed(() => buildMegaCandidatesByDex(props.roster))
  const requests = computed(() => {
    const top = leaders.value.map(e => e.id)
    const ids = new Set(lineup.value.map(e => e.id))
    if (fill.value) {
      for (const m of [...props.members,...(props.opponent || [])]) {
        if ((m.moves || []).filter(Boolean).length < 4) ids.add(entryFor(m.pokemon).id)
      }
    }
    const extra = [...ids].filter(id => id && !top.includes(id))
    return [top.join(','),extra.join(',')].join('|')
  })
  async function prepare(m, catalogs) {
    const pokemon = byName.value.get(m.pokemon.apiName) || m.pokemon
    const display = resolveEffectivePokemon({ ...m,pokemon },megas.value)
    let ability = m.ability
    if (isMegaPokemon(display)) {
      const id = display.apiName
      if (!megaAbilities.has(id)) {
        megaAbilities.set(id,pokemonRosterApi.getPokemonAbilities(id)
          .then(r => r.data?.[0]).catch(() => { megaAbilities.delete(id); return null }))
      }
      ability = await megaAbilities.get(id)
    }
    return battleProfile({ ...m, pokemon, display, ability, types:isMegaPokemon(display) ? [] : m.types },catalogs.moves)
  }

  // Resolve all popular builds in a single cached batch, including the data
  // shared with the one-on-one tab. Only look up off-list species separately.
  watch([requests,() => props.mode,() => props.loading,() => props.roster,() => props.members,
    () => props.opponent,fill,() => props.retry], async ([groups,battleMode,loading],_,cleanup) => {
    let active = true
    cleanup(() => { active = false })
    data.value = null
    failed.value = false
    busy.value = true
    if (loading) return
    let partial = false
    const batch = list => list ? fetchSpeciesBatch({
      format:import.meta.env.VITE_VGC_META_FORMAT || 'M-D',battleMode,
      speciesIds:list.split(','),topMoves:4,topItems:4,topAbilities:3,
    }).catch(() => { partial = true; return null }) : null
    try {
      const [moves,abilities,items,top,more] = await Promise.all([
        getMoveLookupMap(),getAbilityLookupMap(),getItemLookupMap(),...groups.split('|').map(batch),
      ])
      if (!active) return
      const catalogs = { moves, abilities, items }
      const rows = new Map([...(top?.species || []),...(more?.species || [])]
        .map(row => [row.speciesId.toLowerCase(),row]))
      const usage = e => usageMember(e.pokemon,rows.get(e.id),catalogs)
      const fromTeam = (m,source) => {
        if (!fill.value || (m.moves || []).filter(Boolean).length >= 4) return prepare({ ...m,source },catalogs)
        const suggested = usage(entryFor(m.pokemon)).moves
        return prepare(withSuggestedMoves({ ...m,source },suggested),catalogs)
      }
      const entries = new Map([...leaders.value,...lineup.value].filter(e => e.id).map(e => [e.id,e]))
      const [own, presets, popular] = await Promise.all([
        Promise.all(props.members.map(m => fromTeam(m,'team'))),
        Promise.all((props.opponent || []).slice(0,6).map(m => fromTeam(m,'shared'))),
        Promise.all([...entries].map(async ([id,e]) => [id,await prepare(usage(e),catalogs)])),
      ])
      if (active) {
        data.value = { own,presets,popular:new Map(popular) }
        failed.value = partial
      }
    } catch {
      if (active) failed.value = true
    } finally {
      if (active) busy.value = false
    }
  },{ immediate:true })

  const own = computed(() => data.value?.own || [])
  const column = (entry,profile) => ({ entry,...analyzeColumn(own.value,profile,props.mode,props.rule) })
  const columns = computed(() => !data.value ? [] : lineup.value.map(entry => column(entry,
    entry.preset != null ? data.value.presets[entry.preset] : data.value.popular.get(entry.id))))
  const batch = computed(() => !data.value ? [] : leaders.value.map(entry =>
    columns.value.find(c => c.entry.id === entry.id) || column(entry,data.value.popular.get(entry.id))))
  const pinned = ref([])
  watch([lineup,() => props.mode,fill],() => { pinned.value = [] })
  const plans = computed(() => squadPlans(own.value,columns.value,props.mode,pinned.value))
  return { own, columns, lineup, batch, plans, pinned, busy, failed, fill, custom, change }
}
