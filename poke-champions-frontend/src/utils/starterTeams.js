import { hasMoveFlags, isSpreadMove } from '../data/moveFlags'
import { attackType, defenseMultipliers } from './battleRules'
import { HITS_ALLY } from './battleMatchup'
import { identifyRoles, benefits } from './teamGeneration/roles'
import { asFighter, validateCompleteTeam, validSelection } from './teamGeneration/validation'

export function starterProblem(team, { season, rulesVersion, now = Date.now() }) {
  if (!team.enabled) return 'withdrawn'
  if (team.format !== 'doubles' || !rulesVersion || team.rulesVersion !== rulesVersion) return 'rules'
  if (!season || team.season !== season) return 'season'
  const start = Date.parse(team.reviewedAt)
  const end = Date.parse(team.expiresAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(now) || now < start || now >= end) return 'expired'
  if (!Number.isInteger(team.version) || team.version < 1 ||
      !/^https:\/\/pokepast\.es\/[a-f0-9]{16}$/.test(team.sourceUrl) ||
      !/^[a-f0-9]{64}$/.test(team.sourceDigest)) return 'source'
  return null
}

function lineup(members, picks) {
  if (picks?.lead?.length !== 2 || picks.back?.length !== 2) return null
  const chosen = [...picks.lead, ...picks.back].map(id => members.find(m => m.pokemon.apiName === id))
  if (!validSelection('doubles', members, chosen.map(m => m?.slotIdx))) return null
  return { lead: chosen.slice(0, 2), back: chosen.slice(2) }
}

const supportTargets = {
  protect: 'self', 'follow-me': 'self', 'wide-guard': 'team', tailwind: 'team', 'trick-room': 'field',
}

// Lessons only claim targets for the active pairs. Unknown targeting rules
// (including friendly fire) need editorial review, never a guessed target.
function resolveActions(actions, allies, enemies) {
  if (!Array.isArray(actions) || !actions.length || new Set(actions.map(a => a.actor)).size !== actions.length) return null
  const result = []
  for (const { actor, move, target } of actions) {
    const member = allies.find(m => m.pokemon.apiName === actor)
    const skill = member?.moves.find(m => m.name === move)
    if (!skill) return null
    const special = supportTargets[move]
    let destination = target
    if (special) {
      if (target !== special || skill.category !== 'STATUS') return null
    } else {
      if (!attackType(skill) || !hasMoveFlags(move) || HITS_ALLY.has(move)) return null
      const spread = isSpreadMove(move) || (move === 'expanding-force' &&
        allies.some(m => m.ability.name === 'psychic-surge') && !member.types.includes('flying'))
      if (spread && target !== 'foes') return null
      if (!spread) {
        destination = enemies.find(m => m.pokemon.apiName === target)
        if (!destination || defenseMultipliers(destination.types, destination.ability)[attackType(skill)] === 0) return null
      }
    }
    result.push({ actor: member, move: skill, target: destination })
  }
  return result
}

function validStrategy(id, lead, turns, alternative, opening) {
  const [first, second] = lead
  const [a, b] = alternative.lead
  const can = (m, name) => m.moves.some(move => move.name === name)
  const field = m => identifyRoles(m).fields.includes(id)
  const uses = (turn, member, skill) => turns[turn].some(action =>
    action.actor === member && action.move.name === skill)
  if (id === 'rain') {
    const target = turns[0].find(action => action.move.name === 'ice-beam')?.target
    return field(first) && first.ability.name === 'drizzle' && second.ability.name === 'swift-swim' &&
      benefits(id, asFighter(second)) && uses(0, first, 'wide-guard') && uses(0, second, 'ice-beam') &&
      target && defenseMultipliers(target.types, target.ability).ice === 4 &&
      opening.every(action => action.target === 'foes') && uses(2, second, 'protect') &&
      can(a, 'fake-out') && alternative.back.some(field)
  }
  if (id === 'tailwind') {
    return field(first) && uses(0, first, 'tailwind') && second.ability.name === 'drought' &&
      uses(0, second, 'solar-beam') && uses(1, second, 'heat-wave') && uses(2, second, 'protect') &&
      can(first, 'moonblast') && opening.some(action => action.move.name === 'thunderbolt' && action.target === second) &&
      benefits(id, asFighter(second)) && can(a, 'protect') && can(b, 'protect') && alternative.back.some(field)
  }
  if (id === 'trick-room') {
    return first.ability.name === 'psychic-surge' && identifyRoles(first).roles.includes('cover') &&
      field(second) && uses(0, first, 'follow-me') && uses(0, second, 'trick-room') &&
      opening.every(action => action.target === second) && uses(1, second, 'expanding-force') && uses(2, second, 'protect') &&
      benefits(id, asFighter(second)) && can(a, 'fake-out') && field(b)
  }
  return false
}

// Fail closed for this edition only. A blocked card intentionally has no
// hydrated members, actions or picks for a caller to accidentally apply.
export function checkStarter(team, { catalog, sourceVerified, ...context }) {
  const blocked = (reason, details) => ({ id: team.id, ready: false, reason, details })
  const problem = starterProblem(team, context)
  if (problem) return blocked(problem)
  if (sourceVerified !== true) return blocked('source')
  if (!catalog) return blocked('data')
  const own = validateCompleteTeam(catalog, team.slots)
  const opponent = validateCompleteTeam(catalog, team.practice.slots)
  for (const check of [own, opponent]) {
    if (!check.ready) return blocked('roster', [...check.errors, ...check.missing])
  }
  const basic = lineup(own.members, team.basic)
  const alternative = lineup(own.members, team.alternative)
  const practice = lineup(opponent.members, team.practice.picks)
  if (!basic || !alternative || !practice || basic.lead.every(m => alternative.lead.includes(m))) return blocked('picks')
  const opening = resolveActions(team.opening, practice.lead, basic.lead)
  const turns = team.turns.map(actions => resolveActions(actions, basic.lead, practice.lead))
  if (opening?.length !== 2 || turns.length !== 3 || turns[0]?.length !== 2 || !turns.every(Boolean) ||
      !validStrategy(team.id, basic.lead, turns, alternative, opening)) return blocked('lesson')
  return {
    id: team.id, ready: true, version: team.version, format: team.format, season: team.season,
    rulesVersion: team.rulesVersion, reviewedAt: team.reviewedAt, expiresAt: team.expiresAt,
    adapted: team.adapted, sourceUrl: team.sourceUrl, reviewUrl: team.reviewUrl,
    members: own.members, basic, alternative, turns,
    practice: { ...practice, members: opponent.members, opening },
  }
}
