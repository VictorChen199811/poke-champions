import { buildOpponentFighter, evaluateDuel, isWinning } from '../battleMatchup'
import { checkTeam, speciesKey } from '../teamCheckup'
import { teamLinks } from './roles'
import { asFighter, validateTeam } from './validation'

const DEFAULT_WEIGHTS = {
  balanced: { defense: 25, matchup: 15, synergy: 15, coverage: 10, roles: 15, partners: 10, speed: 5, usage: 5 },
  offense:  { defense: 10, matchup: 15, synergy: 20, coverage: 25, roles: 5, partners: 10, speed: 10, usage: 5 },
  counter:  { defense: 15, matchup: 35, synergy: 10, coverage: 15, roles: 5, partners: 10, speed: 5, usage: 5 },
}
export const WEIGHTS = {
  singles: structuredClone(DEFAULT_WEIGHTS),
  doubles: structuredClone(DEFAULT_WEIGHTS),
}

const percent = (n, total) => total ? Math.min(100, Math.max(0, 100 * n / total)) : null

// All directions share the same denominators. Missing dimensions are omitted,
// while a measured zero still contributes its full weight.
export function weightedScore(metrics, weights) {
  let sum = 0
  let total = 0
  for (const [name, weight] of Object.entries(weights)) {
    if (!Number.isFinite(metrics[name])) continue
    sum += metrics[name] * weight
    total += weight
  }
  return total ? Math.round(sum / total * 100) / 100 : null
}

export function matchupScore(answers) {
  const covered = answers.filter(n => n >= 1).length
  const backup = answers.filter(n => n >= 2).length
  return { covered, backup, total: answers.length, score: percent(7 * covered + 3 * backup, 10 * answers.length) }
}

function partnerFrequency(team, sample) {
  const keys = new Set(team.map(m => speciesKey(m.pokemon)))
  const pairs = n => n * (n - 1) / 2
  // A reference containing k members contributes C(k,2) of our 15 pairs.
  // Five virtual empty samples dampen a single matching reference.
  const matches = sample.reduce((sum, row) => sum + pairs(row.filter(k => keys.has(k)).length), 0)
  return { matches, samples: sample.length, pairs: pairs(team.length),
    score: sample.length ? percent(matches, pairs(team.length) * (sample.length + 5)) : null }
}

function compareOpponents(fighters, snapshot, request, links, cache) {
  const doubles = request.format === 'doubles'
  // Cache lifetime is one search, with a fixed format and opponent snapshot.
  const keys = fighters.map(f => JSON.stringify([f.pokemon.apiName, f.item, f.ability, f.stats, [...f.slugs]]))
  const results = []
  const missing = [...snapshot.missing]
  for (const member of snapshot.profiles) {
    const foe = buildOpponentFighter(member)
    const id = member.pokemon.apiName
    if (!foe.moves.length || foe.estimated) {
      missing.push({ id, reason: 'missingAttack' })
      continue
    }
    const wins = []
    const faster = []
    for (const [i, fighter] of fighters.entries()) {
      if (!fighter.moves.length) continue
      const key = keys[i] + ':' + id
      if (!cache.has(key)) {
        const duel = evaluateDuel(fighter, foe, { doubles })
        cache.set(key, Boolean(duel.attack && duel.threat && isWinning(duel)))
      }
      if (cache.get(key)) wins.push(i)
      // Speed targets compare same-priority actions, not a guarantee to move first.
      const assisted = links.some(l => l.to === i && l.kind === request.tactic)
      const speed = assisted && request.tactic === 'tailwind' ? fighter.speed * 2 : fighter.speed
      const reverse = request.tactic === 'trick-room'
      if (reverse ? assisted && speed < foe.speed : speed > foe.speed) faster.push(i)
    }
    results.push({ id, wins, faster })
  }
  return { results, missing }
}

/** Final scoring always rehydrates from the current roster. Never score a
 * provisional or invalid build as a successful generation. */
export function scoreTeam(request, snapshot, slots, cache = new Map()) {
  const validation = validateTeam(request, snapshot, slots)
  if (!validation.ready) return { validation, scores: null }
  const { team, defense, exposed, shared, gaps } = checkTeam(validation.members, snapshot)
  const fighters = team.map(asFighter)
  const doubles = request.format === 'doubles'
  const { tags, links, clashes } = teamLinks(team, fighters, doubles)
  if (request.tactic !== 'auto' && !links.some(l => l.kind === request.tactic)) {
    validation.errors.push({ code: 'missingTacticPair', field: 'tactic' })
    validation.ready = false
    return { validation, scores: null }
  }
  const required = ['physical', 'special', 'bulk', 'speed', ...(doubles ? ['cover', 'disrupt'] : ['pivot', 'setup'])]
  const absent = required.filter(role => !tags.some(t => t.roles.includes(role)))
  const linked = new Set(links.flatMap(l => [l.from, l.to]))
  const quad = defense.reduce((n, row) => n + row.quad, 0)
  const partners = partnerFrequency(team, snapshot.sample)
  const { results, missing } = compareOpponents(fighters, snapshot, request, links, cache)
  const matchup = matchupScore(results.map(r => r.wins.length))
  const used = team.reduce((sum, m) => sum + (snapshot.usage.get(m.display.apiName) ?? 0), 0)
  const metrics = {
    defense: percent(defense.length - exposed - (shared + quad) / 2, defense.length),
    matchup: matchup.score,
    synergy: percent(linked.size - clashes.length / 2, team.length),
    coverage: percent(snapshot.leaders.length - gaps.length, snapshot.leaders.length),
    roles: percent(required.length - absent.length, required.length),
    partners: partners.score,
    speed: percent(results.filter(r => r.faster.length).length, results.length),
    usage: snapshot.usage.size ? percent(used, team.length) : null,
  }
  const scores = Object.fromEntries(Object.entries(WEIGHTS[request.format])
    .map(([name, weights]) => [name, weightedScore(metrics, weights)]))
  return { validation, metrics, scores, evidence: {
    tags, links, clashes, absent, exposed, shared, quad, partners, matchup, opponents: results, missing,
    targets: snapshot.leaders.length, gaps: gaps.map(g => g.id),
    source: snapshot.source, asOf: snapshot.asOf, season: snapshot.season,
    dataVersion: request.dataVersion, scoreVersion: request.scoreVersion,
  } }
}
