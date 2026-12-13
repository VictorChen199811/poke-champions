import { normalizeSearchKeyword } from './searchNormalize'
import { comparePokemonByFormId } from './pokemonSort'

export const STAT_FIELDS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
export const SORT_VALUES = ['dex', 'speed-desc', 'speed-asc']

export function invalidStatRanges(filters) {
  return STAT_FIELDS.filter((field) => {
    const min = statBound(filters[`${field}Min`])
    const max = statBound(filters[`${field}Max`])
    return min !== '' && max !== '' && Number(min) > Number(max)
  })
}

function queryString(value) {
  return typeof value === 'string' ? value : ''
}

function statBound(value) {
  const raw = typeof value === 'number' ? String(value) : queryString(value)
  const number = Number(raw)
  return Number.isInteger(number) && number >= 0 && number <= 255 && raw !== ''
    ? String(number)
    : ''
}

export function readPokemonFilters(query = {}) {
  const filters = {
    q: queryString(query.q),
    type: queryString(query.type),
    type2: queryString(query.type2),
    mega: query.mega === '1',
    move: queryString(query.move),
    ability: queryString(query.ability),
    sort: SORT_VALUES.includes(query.sort) ? query.sort : 'dex',
  }
  if (!filters.type || filters.type === filters.type2) filters.type2 = ''
  for (const field of STAT_FIELDS) {
    filters[`${field}Min`] = statBound(query[`${field}Min`])
    filters[`${field}Max`] = statBound(query[`${field}Max`])
  }
  return filters
}

export function writePokemonFilters(filters) {
  const query = {}
  for (const key of ['q', 'type', 'move', 'ability']) {
    if (filters[key]) query[key] = filters[key]
  }
  if (filters.type && filters.type2 && filters.type !== filters.type2) query.type2 = filters.type2
  if (filters.mega) query.mega = '1'
  if (filters.sort && filters.sort !== 'dex') query.sort = filters.sort
  for (const field of STAT_FIELDS) {
    for (const suffix of ['Min', 'Max']) {
      const key = `${field}${suffix}`
      const value = statBound(filters[key])
      if (value) query[key] = value
    }
  }
  return query
}

export function pokemonNameKeys(pokemon) {
  return [pokemon.displayName, pokemon.chineseName, pokemon.japaneseName, pokemon.apiName]
    .map(normalizeSearchKeyword)
}

function matchesName(pokemon, token, nameKeys) {
  const exactDex = token.match(/^(?:#0*|0+)(\d+)$/)
  if (exactDex) return Number(exactDex[1]) === Number(pokemon.nationalDexNumber)
  if (/^\d+$/.test(token) && String(pokemon.nationalDexNumber ?? '').includes(token)) return true
  return (nameKeys?.get(pokemon) || pokemonNameKeys(pokemon)).some((name) => name.includes(token))
}

export function filterPokemonAdvanced(pokemon, filters, moveLearners = null, abilityPokemon = null, nameKeys = null) {
  const tokens = normalizeSearchKeyword(filters.q).split(/\s+/).filter(Boolean)
  const needsStats = STAT_FIELDS.some((field) => filters[`${field}Min`] !== '' || filters[`${field}Max`] !== '')
  const filtered = pokemon.filter((p) => {
    if (tokens.length && !tokens.every((token) => matchesName(p, token, nameKeys))) return false
    if (filters.type && !p.types?.includes(filters.type)) return false
    if (filters.type2 && !p.types?.includes(filters.type2)) return false
    if (filters.mega && !p.mega && !p.isMega) return false
    if (filters.move && !moveLearners?.has(p.apiName)) return false
    if (filters.ability && !abilityPokemon?.has(p.apiName)) return false
    if (needsStats && !p.statsSynced) return false
    for (const field of STAT_FIELDS) {
      const value = Number(p[field])
      const min = filters[`${field}Min`]
      const max = filters[`${field}Max`]
      if (min !== '' && (!Number.isFinite(value) || value < Number(min))) return false
      if (max !== '' && (!Number.isFinite(value) || value > Number(max))) return false
    }
    return true
  })
  if (filters.sort === 'speed-desc' || filters.sort === 'speed-asc') {
    const sign = filters.sort === 'speed-desc' ? -1 : 1
    return [...filtered].sort((a, b) => {
      if (a.statsSynced !== b.statsSynced) return a.statsSynced ? -1 : 1
      return sign * ((Number(a.speed) || 0) - (Number(b.speed) || 0)) || comparePokemonByFormId(a, b)
    })
  }
  return filtered
}
