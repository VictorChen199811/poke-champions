import { starterAvailable } from '../utils/teamFeatureFlags'
import { starterTeams } from '../data/starterTeams'
import { builderMembers } from '../utils/teamGeneration/session'
import { draftKey } from '../utils/teamGeneration/request'
import { checkStarter, starterProblem } from '../utils/starterTeams'
import { createRosterSnapshot } from '../utils/teamGeneration/snapshot'
import { itemRosterApi } from './itemRoster'
import { pokemonRosterApi } from './pokemonRoster'
import { vgcMetaApi } from './vgcMeta'

// Anonymous reads of pinned public pastes only. Never forward the app API key,
// the current route, a roster, or any builder data to the source.
export async function verifyStarterSource(team, read = fetch) {
  const response = await read(team.sourceUrl + '/raw', {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return false
  const text = (await response.text()).trim().replace(/\s+/g, ' ')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') === team.sourceDigest
}

async function loadCatalog(fresh = false) {
  const [{ data: roster }, { data: items }, { data: batch }] = await Promise.all([
    pokemonRosterApi.getPokemonList({ fresh }), itemRosterApi.getItems(), pokemonRosterApi.getDetailsBatch({ fresh }),
  ])
  return createRosterSnapshot({ roster, items, batch })
}

// Re-run on preview and before using a team. Do not persist positive checks.
export async function loadStarterTeams({
  teams = starterTeams, rulesVersion = import.meta.env.VITE_VGC_META_FORMAT || 'M-D',
  readSeason = () => vgcMetaApi.getRankedSeason(), readCatalog = loadCatalog,
  verify = verifyStarterSource, clock = Date.now,
} = {}) {
  teams = teams.filter(team => starterAvailable(team.id))
  const unavailable = id => ({ id, ready: false, reason: 'data' })
  let season
  try {
    season = await readSeason()
    if (!season) throw new Error('missingSeason')
  } catch {
    return teams.map(t => unavailable(t.id))
  }
  const context = { season, rulesVersion, now: clock() }
  let catalog
  return Promise.all(teams.map(async team => {
    const problem = starterProblem(team, context)
    if (problem) return { id: team.id, ready: false, reason: problem }
    try {
      catalog ??= readCatalog()
      const [data, sourceVerified] = await Promise.all([catalog, verify(team).catch(() => false)])
      return checkStarter(team, { ...context, now: clock(), catalog: data, sourceVerified })
    } catch {
      return unavailable(team.id)
    }
  }))
}

// Verify only the edition the player saw. Never trust a URL or a preview
// payload as the source of the six records written to the builder.
export async function recheckStarter(preview, options = {}) {
  const definition = starterTeams.find(team => team.id === preview?.id)
  if (!definition || !starterAvailable(definition.id) || !preview.ready || preview.version !== definition.version) return { error: 'stale' }
  let catalog
  const [fresh] = await loadStarterTeams({
    ...options, teams: [definition],
    readCatalog: async () => (catalog = await (options.readCatalog ?? loadCatalog)(true)),
  })
  if (!fresh.ready) return { error: fresh.reason }
  if (preview.season !== fresh.season || preview.rulesVersion !== fresh.rulesVersion ||
      draftKey(preview.format, preview.members) !== draftKey(fresh.format, fresh.members)) return { error: 'stale' }
  return { members: builderMembers(fresh.members, catalog) }
}
