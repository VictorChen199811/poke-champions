import { buildMegaCandidatesByDex, resolveTypesFromPayload } from '../battleRules'
import { checkupMeta, speciesKey } from '../teamCheckup'
import { ALL_TYPES, STAT_KEYS } from '../teamStats'
import { expandPokemonDetailsBatch } from '../pokemonDetails'
import { SCORE_VERSION } from './request'

export function assertCompatible(request, snapshot) {
  if (request.scoreVersion !== SCORE_VERSION ||
      ['dataVersion', 'rulesVersion', 'format'].some(k => snapshot[k] !== request[k])) {
    throw new TypeError('snapshotMismatch')
  }
}

export function distinctLeaders(meta) {
  const seen = new Set()
  const leaders = []
  for (const entry of meta.byName.values()) {
    const key = speciesKey(entry.pokemon)
    if (seen.has(key)) continue
    seen.add(key)
    leaders.push(entry)
    if (leaders.length === 20) break
  }
  return leaders
}

// References must be attributed to this ruleset and season by the provider.
// Unknown-season examples may seed search, but must not count toward frequency.
function referenceKeys(references, request, roster, season) {
  const unique = new Map()
  for (const row of references) {
    if (!season || row.season !== season || row.format !== request.format ||
      row.rulesVersion !== request.rulesVersion || row.species?.length !== 6) continue
    const mons = row.species.map(name => roster.get(name))
    if (mons.some(p => !p)) continue
    const keys = mons.map(speciesKey).sort()
    if (new Set(keys).size === 6) unique.set(keys.join('|'), keys)
  }
  return [...unique.values()]
}

export function hasStats(pokemon) {
  return STAT_KEYS.every(k => Number.isFinite(pokemon?.[k]) && pokemon[k] > 0)
}

export function knownTypes(pokemon) {
  const types = resolveTypesFromPayload(pokemon)
  return types.length && types.every(t => ALL_TYPES.includes(t)) ? types : []
}

export function createRosterSnapshot(data) {
  let { moves, abilities } = data
  if (data.batch) {
    moves = {}
    abilities = {}
    for (const [name, entry] of expandPokemonDetailsBatch(data.batch)) {
      moves[name] = entry.moves
      abilities[name] = entry.abilities
    }
  }
  return {
    roster: new Map(data.roster.map(p => [p.apiName, p])),
    items: new Map(data.items.map(i => [i.name, i])),
    megaByDex: buildMegaCandidatesByDex(data.roster), moves, abilities,
  }
}

/**
 * Build once per worker from plain data, never from a reactive store.
 * moves/abilities keyed by exact apiName hold roster API rows, not usage data.
 * opponents keyed by speciesId are resolved builds for this ranking snapshot.
 */
export function createSnapshot(request, input) {
  assertCompatible(request, input)
  // The loader can refresh its caches while an evaluation is in progress.
  const data = structuredClone(input)
  const { asOf, source, season, ranking, opponents = {}, references = [] } = data
  if (!source || !Number.isFinite(Date.parse(asOf))) throw new TypeError('missingSource')
  if (ranking && (ranking.battleMode && ranking.battleMode !== request.battleMode ||
      ranking.season && ranking.season !== season ||
      ranking.sourceUpdatedAt && ranking.sourceUpdatedAt !== asOf ||
      ranking.speciesBring && !ranking.speciesRankings && request.format !== 'doubles')) {
    throw new TypeError('rankingMismatch')
  }
  const catalog = createRosterSnapshot(data)
  const { roster } = catalog
  const meta = checkupMeta(data.roster, ranking)
  const leaders = distinctLeaders(meta)
  const sample = referenceKeys(references, request, roster, season)
  const profiles = []
  const missing = []
  for (const { id, pokemon } of leaders) {
    const build = opponents[id]
    if (!hasStats(pokemon) || !build?.moves?.length || !build.ability || !build.heldItem ||
        build.pokemon?.apiName !== pokemon.apiName) {
      missing.push({ id, reason: 'missingProfile' })
      continue
    }
    profiles.push({ ...build, pokemon, types: knownTypes(pokemon) })
  }
  const usage = new Map()
  if (ranking?.speciesRankings) {
    const ranked = [...meta.byName.values()].filter(e => e.rank > 0)
    const max = Math.max(1, ...ranked.map(e => e.rank))
    for (const { pokemon, rank } of ranked) {
      usage.set(pokemon.apiName, 1 - (rank - 1) / Math.max(1, max - 1))
    }
  } else {
    const rates = new Map((ranking?.speciesBring ?? []).map(r => [r.speciesId, r.bringRate]))
    for (const { pokemon, id } of meta.byName.values()) {
      const rate = rates.get(id)
      if (Number.isFinite(rate) && rate >= 0 && rate <= 1) usage.set(pokemon.apiName, rate)
    }
  }
  return {
    format: data.format, dataVersion: data.dataVersion, rulesVersion: data.rulesVersion,
    source, asOf, season, ...catalog,
    leaders, profiles, missing, usage, sample, builds: opponents,
    seeds: references.filter(row => row.format === request.format && row.slots?.length === 6),
  }
}
