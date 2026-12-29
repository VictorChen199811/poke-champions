import { analyzeMatchups } from './battleMatchup'
import { validSelection } from './teamGeneration/validation'

export function practiceOptions(team, cards) {
  const { lead, back, members } = team.practice
  const bench = members.filter(m => !lead.includes(m) && !back.includes(m))
  return [
    { id: 'practice', lead, back },
    { id: 'variant', lead: bench, back: lead },
    ...cards.filter(c => c.ready && c.id !== team.id).map(c => ({ id: c.id, ...c.basic })),
  ]
}

// Only the four assumed opponents take part in this exercise. No editor,
// imports, URL handoff or battle log state is involved.
export function practicePlan(team, option) {
  if (!team?.ready || !option || option.lead.length !== 2 || option.back.length !== 2) return null
  const opponents = [...option.lead, ...option.back]
  if (!validSelection('doubles', opponents, opponents.map(m => m.slotIdx))) return null
  const fighters = members => structuredClone(members.map(m => ({ ...m, pokemon: m.display })))
  const result = analyzeMatchups({
    format: 'doubles', myTeam: fighters(team.members), opponentTeam: fighters(opponents), knownOpponents: true,
  })
  const plan = result.plans[0]
  if (!plan || plan.leads.length !== 2 || plan.back.length !== 2 ||
      !validSelection('doubles', team.members, plan.picks.map(row => row.index))) return null
  return {
    lead: plan.leads.map(row => row.member), back: plan.back.map(row => row.member),
    answers: plan.answers.map(({ opponent, row }) => ({ foe: opponent.member, answer: row.member })),
  }
}
