import { ALL_TYPES } from '../composables/useTeamStore'
import { defenseMultipliers, isKnownStatusMove } from './battleRules'

// Same defensive modifiers and damaging-move definition as the team overview.
export function analyzeLineup(members) {
  const counts = Object.fromEntries(ALL_TYPES.map(type => [type,0]))
  const coverage = new Set()
  let incomplete = false
  for (const member of members) {
    if (member.types?.length) {
      const match = defenseMultipliers(member.types, member.ability)
      for (const type of ALL_TYPES) if (match[type] > 1) counts[type]++
    } else incomplete = true
    for (const move of member.moves || []) {
      const type = String(move?.type || '').toLowerCase()
      if (ALL_TYPES.includes(type) && !isKnownStatusMove(move)) coverage.add(type)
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
