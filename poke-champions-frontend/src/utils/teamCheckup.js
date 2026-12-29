import { ALL_TYPES } from './teamStats'
import { attackType, defenseMultipliers, isMegaPokemon, resolveTypesFromPayload } from './battleRules'
import { buildPokemonByLimitlessSlugMap } from './limitlessSpeciesId'

export function speciesKey(p) {
  const dex = Number(p?.nationalDexNumber)
  return Number.isFinite(dex) && dex > 0 ? 'dex:' + dex : 'api:' + String(p?.apiName || '').toLowerCase()
}

export function openingDefense(types, ability, held) {
  const values = defenseMultipliers(types, ability)
  if (String(held?.name || held || '').toLowerCase().replace(/[^a-z]/g,'') === 'airballoon') values.ground = 0
  return values
}

function knownTypes(payload) {
  const types = resolveTypesFromPayload(payload)
  return types.length && types.every(type => ALL_TYPES.includes(type)) ? types : []
}

// Ranked data is an ordinal list. Tournament data uses bring rate instead.
// Never treat a ranking score as usage percentage or an inferred moveset.
export function checkupMeta(roster, snapshot) {
  const lookup = buildPokemonByLimitlessSlugMap(roster)
  const ranked = Array.isArray(snapshot?.speciesRankings)
  const rows = ranked ? snapshot.speciesRankings : snapshot?.speciesBring || []
  const order = row => ranked ? Number(row.rank) || Infinity : -Number(row.bringRate || 0)
  const byName = new Map()
  for (const row of [...rows].sort((a,b) => order(a) - order(b) || String(a.speciesId).localeCompare(String(b.speciesId), 'en'))) {
    const id = String(row.speciesId || '').toLowerCase()
    const pokemon = lookup.get(id)
    if (!pokemon || byName.has(pokemon.apiName)) continue
    const types = knownTypes(pokemon)
    if (!types.length) continue
    byName.set(pokemon.apiName, {
      id, pokemon, types, rank:ranked ? Number(row.rank) || null : null,
      multipliers:defenseMultipliers(types),
    })
  }
  return { byName, leaders:[...byName.values()].slice(0,24) }
}

function duplicateGroups(team) {
  const groups = new Map()
  function add(kind, id, member) {
    if (!id) return
    const key = kind + ':' + id
    if (!groups.has(key)) groups.set(key, { kind, key, members:[] })
    groups.get(key).members.push(member)
  }
  for (const m of team) {
    add('duplicateSpecies', speciesKey(m.pokemon), m)
    add('duplicateItem', String(m.heldItem?.name || '').trim().toLowerCase() || m.heldItem?.id, m)
  }
  return [...groups.values()].filter(g => g.members.length > 1)
}

export function checkTeam(members, meta) {
  const team = members.filter(m => m?.pokemon).map(m => {
    const types = knownTypes(m.types?.length ? m.types : m.pokemon)
    return { ...m, defense:types.length ? openingDefense(types,m.ability,m.heldItem) : null,
      attacks:new Set((m.moves || []).map(attackType).filter(Boolean)) }
  })
  const defense = ALL_TYPES.map(type => {
    const values = team.map(m => m.defense?.[type])
    const weak = values.filter(v => v > 1).length
    const safe = values.filter(v => v < 1).length
    const quad = values.filter(v => v >= 4).length
    const threats = meta.leaders.filter(r => r.types.includes(type))
    return { type, values, weak, safe, quad, threats }
  }).sort((a,b) => risk(b) - risk(a))
  const gaps = meta.leaders.filter(row =>
    !team.some(m => [...m.attacks].some(type => row.multipliers[type] > 1)))
  const options = ALL_TYPES.map(type => ({
    type, count:gaps.filter(r => r.multipliers[type] > 1).length,
  })).filter(r => r.count).sort((a,b) => b.count - a.count)
  const attackers = category => team.filter(m => (m.moves || []).some(move =>
    attackType(move) && String(move.category || move.damageClass).toUpperCase() === category)).length
  return { team, defense, gaps, options, duplicates:duplicateGroups(team),
    physical:attackers('PHYSICAL'), special:attackers('SPECIAL'), incomplete:team.some(m => !m.defense),
    shared:defense.filter(r => r.weak >= 2).length,
    exposed:defense.filter(r => r.weak && !r.safe).length,
    unarmed:team.filter(m => !m.attacks.size).length }
}

// Prioritize overlap, quadruple weaknesses and lack of switch-ins.
// Common attacking types have a bounded weight, even when rankings are skewed.
function risk({ weak, safe, quad, threats }) {
  if (!weak) return 0
  return (weak + 2 * (weak - 1) + quad + (safe ? 0 : 3)) * (1 + Math.min(8, threats.length) / 10)
}

export function recommendPartners(report, roster, meta, focus, slot, { profiles, limit = 3, score, distinct = true } = {}) {
  if (!report.team.length || report.incomplete || !focus) return []
  const occupied = new Set(report.team.map(m => speciesKey(m.pokemon)))
  const outgoing = report.team.find(m => m.slotIdx === slot)
  const results = []
  for (const pokemon of roster) {
    if (!pokemon.apiName || isMegaPokemon(pokemon) || occupied.has(speciesKey(pokemon))) continue
    const types = knownTypes(pokemon)
    if (!types.length) continue
    const profile = profiles?.get(pokemon.apiName)
    const defense = openingDefense(profile?.box.types || types, profile?.member.ability, profile?.box.item)
    if (defense[focus] >= 1) continue
    const entry = meta.byName.get(pokemon.apiName)
    const helped = [], cost = []
    let gain = 0
    let shared = 0, exposed = 0
    for (const row of report.defense) {
      const before = outgoing?.defense[row.type]
      const after = defense[row.type]
      const weak = row.weak - Number(before > 1) + Number(after > 1)
      const safe = row.safe - Number(before < 1) + Number(after < 1)
      const quad = row.quad - Number(before >= 4) + Number(after >= 4)
      if (weak >= 2) shared++
      if (weak && !safe) exposed++
      const delta = risk(row) - risk({ weak, safe, quad, threats:row.threats })
      gain += delta
      if (delta > 0 || (row.weak && after < 1 && !(before < 1))) helped.push(row.type)
      if (delta < 0) cost.push(row.type)
    }
    if (outgoing && defense[focus] >= outgoing.defense[focus]) continue
    if (!helped.includes(focus)) helped.unshift(focus)
    const row = { pokemon, types:profile?.box.types || types, entry, gain, helped, cost, shared, exposed, mult:defense[focus] }
    if (score) Object.assign(row, score(profile, row))
    results.push(row)
  }
  // Only compare like with like. Type-only alternatives fill any open rows.
  results.sort((a,b) => Number(!!b.duel?.attack) - Number(!!a.duel?.attack) ||
    (b.adjusted ?? b.gain) - (a.adjusted ?? a.gain) || a.mult - b.mult ||
    (a.entry?.rank ?? Infinity) - (b.entry?.rank ?? Infinity) ||
    Number(!!b.entry) - Number(!!a.entry) || a.pokemon.apiName.localeCompare(b.pokemon.apiName))
  // A second Pokémon with identical typing yields the same projection.
  // Show the highest-ranked distinct combinations, skipping regional duplicates.
  const shown = new Set()
  const pairs = new Set()
  const choices = []
  for (const row of results) {
    const key = speciesKey(row.pokemon)
    const pair = [...row.types].sort().join('/')
    if (shown.has(key) || (distinct && pairs.has(pair))) continue
    shown.add(key)
    pairs.add(pair)
    choices.push(row)
    if (choices.length === limit) break
  }
  return choices
}
