// Main-thread adapter. No builder state or API clients enter the worker.
import { itemRosterApi } from './itemRoster'
import { pokemonRosterApi } from './pokemonRoster'
import { isOpggMetaSource } from './vgcMeta'
import { useVgcMetaCached } from '../composables/useVgcMetaCached'
import { getAbilityLookupMap } from '../utils/abilityCatalog'
import { getMoveLookupMap } from '../utils/moveCatalog'
import { buildItemLookupMap, getItemCatalog } from '../utils/itemCatalog'
import { usageMember } from '../utils/checkupBattle'
import { checkupMeta } from '../utils/teamCheckup'
import { isMegaPokemon } from '../utils/battleRules'
import { assertCompatible, distinctLeaders } from '../utils/teamGeneration/snapshot'
import { slotSnapshot } from '../utils/teamGeneration/request'

async function readExamples(format) {
  const { teamShareApi } = await import('./teamShareApi')
  const { data } = await teamShareApi.list('latest', 0, 3, format)
  const codes = [...new Set(data.content.map(row => row.shareCode).filter(Boolean))].slice(0, 3)
  return codes.length ? (await teamShareApi.compare(codes)).data : []
}

// The public DTO currently lacks season and regulation. Strip personal text,
// results and author data. Undated lineups are seeds only, never usage evidence.
function examplesFor(rows, format) {
  return rows.filter(r => r.isPublic && !r.expired && r.battleFormat === format &&
    Array.isArray(r.teamSnapshot) && r.teamSnapshot.length === 6 && r.teamSnapshot.every(m => m?.pokemon?.apiName))
    .map(r => ({
      format, shareCode: r.shareCode, season: r.season, rulesVersion: r.rulesVersion,
      species: r.teamSnapshot.map(m => m.pokemon.apiName), slots: r.teamSnapshot.map(slotSnapshot),
    }))
}

const memo = (cache, key, load) => {
  if (!cache.has(key)) cache.set(key, load().catch(error => {
    cache.delete(key)
    throw error
  }))
  return cache.get(key)
}

/** Scope this cache to a builder session. Discard it when leaving the builder. */
export function createGenerationSource({
  rosterApi = pokemonRosterApi, meta = useVgcMetaCached(), ranked = isOpggMetaSource(),
  loadItems = getItemCatalog, loadMoves = getMoveLookupMap, loadAbilities = getAbilityLookupMap,
  loadExamples = readExamples,
} = {}) {
  const datasets = new Map()
  const details = new Map()
  const keyOf = r => JSON.stringify([r.format, r.rulesVersion, r.dataVersion])

  async function load(request) {
    const { format, battleMode, dataVersion, rulesVersion } = request
    const params = ranked ? { battleMode, compact: true } : { format: rulesVersion }
    const [list, items, ranking, rows] = await Promise.all([
      rosterApi.getPokemonList(), loadItems(),
      ranked || format === 'doubles' ? meta.fetchSnapshot(params).catch(() => null) : null,
      loadExamples(format).catch(() => []),
    ])
    if (ranking?.battleMode && ranking.battleMode !== battleMode) throw new TypeError('rankingMismatch')
    const roster = list.data
    const data = {
      format, rulesVersion, dataVersion, roster, items, ranking,
      season: ranking?.season, asOf: ranking?.sourceUpdatedAt || ranking?.computedAt || new Date().toISOString(),
      source: ranking?.sourceLabel || ranking?.source || (ranking ? 'limitless' : 'roster'),
      opponents: {}, references: examplesFor(rows, format), moves: {}, abilities: {},
    }
    const leaders = distinctLeaders(checkupMeta(roster, ranking))
    if (!leaders.length) return data
    const [batch, moves, abilities] = await Promise.all([
      meta.fetchSpeciesBatch({ format: rulesVersion, battleMode, speciesIds: leaders.map(e => e.id),
        topMoves: 4, topItems: 4, topAbilities: 3 }).catch(() => null),
      loadMoves().catch(() => null), loadAbilities().catch(() => null),
    ])
    if (!batch || !moves || !abilities) return data
    // Rankings may roll over between calls. Never mix two vintages.
    if (['season', 'sourceUpdatedAt', 'battleMode'].some(k => batch[k] && batch[k] !== ranking[k])) {
      throw new TypeError('rankingMismatch')
    }
    const catalogs = { moves, abilities, items: buildItemLookupMap(items) }
    for (const { id, pokemon } of leaders) {
      const row = batch.species?.find(s => s.speciesId === id)
      if (row) data.opponents[id] = usageMember(pokemon, row, catalogs)
    }
    return data
  }

  // Only fetch per-species proof for the chosen shortlist. Never send
  // the team, locks, notes or exclusions to the server.
  async function forShortlist(request, names) {
    const key = keyOf(request)
    const data = await memo(datasets, key, () => load(request))
    assertCompatible(request, data)
    const wanted = new Set(names)
    const tasks = []
    for (const p of data.roster) {
      if (!wanted.has(p.apiName)) continue
      if (!isMegaPokemon(p)) tasks.push(['moves', p.apiName])
      tasks.push(['abilities', p.apiName])
    }
    const result = { ...data, moves: {}, abilities: {}, unavailable: [] }
    let next = 0
    async function read() {
      while (next < tasks.length) {
        const [field, id] = tasks[next++]
        try {
          const response = await memo(details, [key, field, id].join('|'), () =>
            field === 'moves' ? rosterApi.getPokemonMoves(id) : rosterApi.getPokemonAbilities(id))
          result[field][id] = response.data
        } catch {
          result.unavailable.push({ field, id })
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, read))
    result.unavailable.sort((a, b) => a.id.localeCompare(b.id) || a.field.localeCompare(b.field))
    return result
  }

  // The same compact learnset dictionary used by the SEO renderer. One
  // anonymous request replaces two calls per species, even on a second pass.
  async function forGeneration(request) {
    const [data, { data: batch }] = await Promise.all([
      memo(datasets, keyOf(request), () => load(request)),
      memo(details, 'batch|' + keyOf(request), () => rosterApi.getDetailsBatch()),
    ])
    assertCompatible(request, data)
    return { ...data, batch }
  }

  return { forShortlist, forGeneration }
}

// Recheck the selected six against the current public rules catalog, without
// sending member identifiers or refreshing the frozen opponent sample.
export async function freshCatalog(rosterApi = pokemonRosterApi, itemsApi = itemRosterApi) {
  const [{ data: roster }, { data: items }, { data: batch }] = await Promise.all([
    rosterApi.getPokemonList({ fresh: true }), itemsApi.getItems(), rosterApi.getDetailsBatch({ fresh: true }),
  ])
  return { roster, items, batch }
}
