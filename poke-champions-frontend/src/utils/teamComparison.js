import { ALL_TYPES } from './teamStats'
import { openingDefense, speciesKey } from './teamCheckup'
import { attackType, resolveTypesFromPayload } from './battleRules'

// Same defensive modifiers and damaging-move definition as the team overview.
export function analyzeLineup(members) {
  const counts = Object.fromEntries(ALL_TYPES.map(type => [type,0]))
  const coverage = new Set()
  let incomplete = false
  for (const member of members) {
    if (member.types?.length) {
      const match = openingDefense(member.types, member.ability, member.heldItem)
      for (const type of ALL_TYPES) if (match[type] > 1) counts[type]++
    } else incomplete = true
    for (const move of member.moves || []) {
      const type = attackType(move)
      if (type) coverage.add(type)
    }
  }
  const weaknesses = Object.entries(counts).filter(([,count]) => count >= 2).sort((a,b) => b[1] - a[1])
  return { weaknesses, coverage:[...coverage], incomplete }
}

export function repeatedSpecies(lineups) {
  const seen = new Set()
  const shared = new Set()
  for (const members of lineups) {
    const names = new Set(members.map(m => m.pokemon?.apiName).filter(Boolean))
    for (const name of names) {
      if (seen.has(name)) shared.add(name)
      seen.add(name)
    }
  }
  return shared
}

// Generated lineups stay local. Analyze the actual form used for battle,
// but compare species by dex number, regardless of form or slot order.
export function compareLocalLineups(lineups, cores, display) {
  const frequency = new Map()
  for (const members of lineups) {
    for (const m of members) {
      const key = speciesKey(m.pokemon)
      frequency.set(key, (frequency.get(key) || 0) + 1)
    }
  }
  return lineups.map(members => {
    const effective = members.map(m => {
      const form = display(m)
      return { ...m, display: form, types: resolveTypesFromPayload(form) }
    })
    const added = effective.flatMap((m, i) => cores[i] ? [] : [{
      slot: i, display: m.display, count: frequency.get(speciesKey(m.pokemon)),
    }])
    return { ...analyzeLineup(effective), added }
  })
}
