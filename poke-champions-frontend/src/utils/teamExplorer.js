import { queryString } from './pokemonHandoff'
import { buildPokemonByLimitlessSlugMap } from './limitlessSpeciesId'

export const tacticIcons = {
  tailwind: 'air', 'trick-room': 'hourglass_bottom', sun: 'sunny', rain: 'rainy',
  sand: 'landscape', snow: 'ac_unit', screens: 'shield', redirection: 'ads_click',
  hazards: 'warning', pivot: 'sync_alt',
}

export function teamFilters(query) {
  const selected = queryString(query.pokemon).toLowerCase().split(',')
    .filter(name => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(name))
  const tactic = queryString(query.tactic)
  return {
    q: queryString(query.q).slice(0, 100),
    pokemon: [...new Set(selected)].slice(0, 6).join(','),
    tactic: Object.hasOwn(tacticIcons, tactic) ? tactic : '',
  }
}

// Keep only the public search state when opening a team or coming back.
export function teamListQuery(query) {
  const { format, sort, page, saved } = query
  const result = { ...teamFilters(query), format, sort, page, saved }
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value))
}

// Team snapshots store base forms. Do not assign a Mega's rank to the base form.
export function metaSuggestions(snapshot, roster, ranked) {
  const rows = ranked ? snapshot?.speciesRankings : snapshot?.speciesBring
  if (!Array.isArray(rows)) return []
  const bySlug = buildPokemonByLimitlessSlugMap(roster)
  const found = new Map()
  const metric = row => Number(ranked ? row.rank : row.bringRate)
  const valid = rows.filter(row => row?.speciesId && Number.isFinite(metric(row)) && metric(row) > 0)
  valid.sort((a, b) => ranked ? metric(a) - metric(b) : metric(b) - metric(a))
  for (const row of valid) {
    const mon = bySlug.get(row.speciesId.toLowerCase())
    if (!mon || mon.mega || mon.isMega || found.has(mon.apiName)) continue
    found.set(mon.apiName, { mon, value: metric(row) })
    if (found.size === 6) break
  }
  return [...found.values()]
}
