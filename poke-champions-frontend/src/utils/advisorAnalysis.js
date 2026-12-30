// Only the interactive advisor compares guessed opening turns. Keep the turn
// simulator out of the team generator and the exact practice-sheet scorer.
import { analyzeMatchups, evaluateDuel, duelField, fieldSpeedMultiplier, WEATHER_SETTERS } from './battleMatchup'
import { isCommander, isHost } from './commander'
import { reserveOrder, singlesFinish } from './advisorFinish'
import { reserveGroups, startSequence, threeTurns } from './doublesBattle'
import { resolvedProfile } from './duelAnalysis'
import { legalPairs, rankLeads } from './doublesTurn'

// The first pass allocates the three rosters using the original close-call rules.
const NEAR_TIE = 0.06
const TURN_WEIGHT = 0.04
const MIN_ADVANTAGE = 0.35
const MAX_PAIRS_TO_CHECK = 3
const STRONG_SUPPORT = 0.5

// After roster allocation, compare a bounded number of distinct pairs.
// The safe plan values the worst quarter of openings as well as the mean.
const PAIR_WEIGHT = 0.1
const SAFE_FLOOR_WEIGHT = 1.5
const MAX_PAIR_COST = 0.15
const MIN_ROSTER_GAIN = 0.6
const mean = values => values.reduce((a, b) => a + b, 0) / values.length
const weather = row => WEATHER_SETTERS[row.fighter.ability]
const tailwind = row => row.fighter.slugs.has('tailwind')
const MIN_PAIR_GAIN = { balanced: 0.6, safe: 0.45, aggressive: 0.3 }
const MAX_ALTERNATIVES = 4
const leadId = option => option.leads.map(r => r.index).join(',')

const keepsEffect = (option, effect) => option.setup.some(e => e.key === effect.key && e.now >= effect.now)
const compatibleRoster = (first, option, missing, gaps) =>
  option.combo.filter(r => !first.combo.includes(r)).length <= 1 &&
  !gaps(option.combo).some(t => !missing.includes(t))

// A one-turn comparison must not spend a finisher, delay Tailwind or
// break a high-value setup such as Drizzle + Swift Swim.
function preservesRoles(first, option) {
  const strong = first.setup.filter(e => e.now >= STRONG_SUPPORT)
  if (strong.some(e => !keepsEffect(option, e))) return false
  if (option.leads.some(r => !first.leads.includes(r) && r.reserve?.gain > 0)) return false
  if (first.leads.some(r => !option.leads.includes(r) && r.fighter.slugs.has('tailwind'))) return false
  return !option.combo.some(r => !option.leads.includes(r) && !first.combo.includes(r) && r.fighter.slugs.has('tailwind'))
}

// Keep a weather setter against opposing weather. A weather-assisted
// finisher can open only when its speed boost is active immediately.
function viablePair(first, option, opposingWeather) {
  if (option.combo.some(r => tailwind(r) && !option.leads.includes(r))) return false
  const field = duelField(...option.leads.map(r => r.fighter))
  if (option.leads.some(r => r.reserve?.gain > 0 && fieldSpeedMultiplier(r.fighter.ability, field) <= 1)) return false
  for (const lead of first.leads) {
    if (option.leads.includes(lead)) continue
    if (lead.reserve?.gain > 0 || (weather(lead) && opposingWeather.some(w => w !== weather(lead)))) return false
  }
  return first.setup.every(e => e.now < STRONG_SUPPORT ||
    keepsEffect(option, e) ||
    // Keep both partners on the roster and the weather setter on the field.
    (first.combo === option.combo && option.leads.some(r => r.index === e.from && weather(r) === e.key)))
}

function pairGain(style, current, next, { sameTeam, keepsSetup, dropsWind }) {
  const delta = next.mean - current.mean
  const floorGain = next.floor - current.floor
  // A stable setup can trade a small amount of average pressure for a
  // substantial improvement against the hardest quarter of opposing leads.
  const defensive = style === 'safe' && sameTeam && keepsSetup && floorGain >= 1 && delta >= -0.1
  const threshold = dropsWind ? 1 : sameTeam ? MIN_PAIR_GAIN[style] : MIN_ROSTER_GAIN
  if (!defensive) {
    if (delta < threshold) return 0
    const votes = next.scores.reduce((sum, score, i) => sum + Math.sign(score - current.scores[i]), 0)
    if (votes <= 0) return 0
  }
  return PAIR_WEIGHT * (delta + (style === 'safe' ? SAFE_FLOOR_WEIGHT * floorGain : 0))
}

function openingCheck(rows, opponents, gaps, doubles) {
  if (opponents.length < 2) return null
  const foes = opponents.map(({ member, fighter }) => resolvedProfile({
    ...member, ...fighter.spread, moves: (member.moves || []).slice(0, 4),
  }))
  if (foes.some(p => !p?.fighter.moves.length)) return null
  if (!doubles) {
    const targets = foes.map(({ fighter }) => ({ ...fighter, speedMin: fighter.speed, speedMax: fighter.speed }))
    const rerank = singlesFinish(rows, targets, (row, f, alliesFainted) =>
      evaluateDuel(row.fighter, f, { alliesFainted }))
    if (!rerank) return null
    return { finish(style, first, options) {
      const missing = gaps(first.combo)
      return rerank(first, options.filter(option => first.scores[style] - option.scores[style] <= NEAR_TIE &&
        compatibleRoster(first, option, missing, gaps)))
    } }
  }
  const pairs = legalPairs(foes, false)
  if (!pairs.length) return null
  const own = new Map(rows.map(r => [r.index, resolvedProfile(r.member)]))
  const cache = new Map()
  function evaluate(option) {
    const key = leadId(option)
    if (cache.has(key)) return cache.get(key)
    const team = option.leads.map(r => own.get(r.index))
    if (team.some(p => !p?.fighter.moves.length)) return null
    const scores = pairs.map(ids => rankLeads(team, ids.map(i => foes[i]))[0]?.score)
    if (!scores.every(Number.isFinite)) return null
    const worst = [...scores].sort((a, b) => a - b).slice(0, Math.ceil(scores.length / 4))
    const result = { scores, mean: mean(scores), floor: mean(worst) }
    cache.set(key, result)
    return result
  }

  function choose(style, options) {
    const first = options[0]
    const missing = gaps(first.combo)
    const seen = new Set([leadId(first)])
    let best = first
    let gain = 0
    for (const option of options) {
      const cost = first.scores[style] - option.scores[style]
      if (cost > NEAR_TIE || seen.size >= MAX_PAIRS_TO_CHECK) break
      if (seen.has(leadId(option)) || !preservesRoles(first, option)) continue
      // The balanced plan gets first pick. Keep its four to avoid taking
      // a different roster away from both subsequent plans.
      if (option.combo !== first.combo) {
        if (style === 'balanced') continue
        if (!compatibleRoster(first, option, missing, gaps)) continue
      }
      seen.add(leadId(option))
      const current = evaluate(first)
      if (current == null) break
      const score = evaluate(option)
      if (score == null || score.mean - current.mean < MIN_ADVANTAGE) continue
      const improvement = TURN_WEIGHT * (score.mean - current.mean) - cost
      if (improvement > gain) {
        best = option
        gain = improvement
      }
    }
    return best
  }

  const opposingWeather = opponents.map(weather).filter(Boolean)
  function refine(style, first, options, tolerance) {
    const current = evaluate(first)
    if (!current) return first
    const missing = gaps(first.combo)
    const seen = new Set([leadId(first)])
    let best = first
    let gain = 0
    for (const option of options) {
      const cost = first.scores[style] - option.scores[style]
      const sameTeam = first.combo === option.combo
      if (cost > tolerance || seen.size >= 1 + MAX_ALTERNATIVES) break
      if (cost > MAX_PAIR_COST && !(sameTeam && style === 'safe')) continue
      if (seen.has(leadId(option)) || !viablePair(first, option, opposingWeather)) continue
      if (!sameTeam && !compatibleRoster(first, option, missing, gaps)) continue
      const dropsWind = first.leads.some(tailwind) && !option.leads.some(tailwind)
      if (dropsWind && style !== 'safe') continue
      seen.add(leadId(option))
      const next = evaluate(option)
      if (!next) continue
      const keepsSetup = first.setup.some(e => e.now >= STRONG_SUPPORT && keepsEffect(option, e))
      const benefit = pairGain(style, current, next, { sameTeam, keepsSetup, dropsWind })
      if (benefit > 0 && benefit - cost > gain) {
        best = option
        gain = benefit - cost
      }
    }
    return best
  }
  const host = rows.find(r => isHost(r.fighter))
  const commander = rows.find(r => isCommander(r.fighter))
  const rush = rows.find(r => r.fighter.ability === 'sand-rush')
  const setters = rows.filter(r => weather(r) === 'sand' &&
    rush?.links.some(link => link.from === r.index && link.key === 'sand' && link.deltas.some(d => d.tempo > 0)))
  const paired = option => option.combo.includes(host) && option.combo.includes(commander)
  const sand = option => option.combo.includes(rush) && setters.some(r => option.leads.includes(r))
  const needsBack = option => {
    const field = duelField(...option.leads.map(r => r.fighter))
    return option.leads.some(r => r.reserve?.gain > 0 && fieldSpeedMultiplier(r.fighter.ability, field) === 1)
  }

  // Actual replacements determine when Commander activates, whether sand
  // is still up, and how many allies have fainted. Use the same opponent
  // openings and replacements across candidates. Unknown items may repeat.
  const projections = new Map()
  let scenarios
  function project(option) {
    const party = [...option.leads, ...reserveOrder(option)]
    const key = party.map(r => r.index).join(',')
    if (projections.has(key)) return projections.get(key)
    const profiles = party.map(r => own.get(r.index))
    if (profiles.some(p => !p?.fighter.moves.length)) return null
    scenarios ??= pairs.flatMap(ids => {
      // Sample complementary legal benches so the first two preview
      // slots are not always the only replacements we consider.
      const groups = reserveGroups(foes, ids, [], false)
      const first = groups[0]
      const other = groups.find(g => g.length && g.every(i => !first.includes(i)))
      return (other ? [first, other] : [first]).map(group =>
        [ids.map(i => foes[i]), group.map(i => foes[i])])
    })
    const scores = scenarios.map(([leads, back]) => {
      const frame = startSequence([...profiles.slice(0,2), ...leads], [profiles.slice(2), back])
      const { alive } = threeTurns(frame)
      return alive[0] - alive[1]
    })
    projections.set(key, scores)
    return scores
  }

  function finish(style, first, options) {
    const late = needsBack(first)
    if (!late && !(host && commander) && !setters.length) return first
    const missing = gaps(first.combo)
    const seen = new Set()
    const alternatives = []
    for (const option of options) {
      if (!late && first.scores[style] - option.scores[style] > MAX_PAIR_COST) break
      if (needsBack(option) || option === first) continue
      if (!late && !paired(option) && !sand(option)) continue
      if (late && first.combo !== option.combo) continue
      if (!compatibleRoster(first, option, missing, gaps) || !preservesRoles(first, option)) continue
      const id = leadId(option) + '/' + option.combo.map(r => r.index).join(',')
      if (seen.has(id)) continue
      seen.add(id)
      alternatives.push(option)
      if (alternatives.length === MAX_ALTERNATIVES) break
    }
    if (!alternatives.length) return first
    const current = evaluate(first)
    const baseline = project(first)
    if (!current || !baseline) return first
    let best = first
    let gain = 0
    // Compare both entry orders when moving a finisher off the field.
    // Only return an explicit order when that order won the projection.
    const routes = late ? alternatives.flatMap(option =>
      [option, { ...option, back: reserveOrder(option).reverse() }]) : alternatives
    for (const option of routes) {
      const next = evaluate(option)
      if (!next || (!late && next.mean < current.mean) || (style === 'safe' && next.floor < current.floor)) continue
      const scores = project(option)
      if (!scores) continue
      const delta = mean(scores) - mean(baseline)
      // Only a misplaced finisher may trade opening pressure for KOs.
      // A live unit already counts for two points in rankLeads.
      if (late && (delta < MIN_ADVANTAGE || 2 * delta < current.mean - next.mean)) continue
      if (delta > gain && scores.reduce((n,s,i) => n + Math.sign(s - baseline[i]), 0) > 0) {
        gain = delta
        best = option
      }
    }
    return best
  }
  return { choose, refine, finish }
}

export function analyzeAdvisor(input) {
  return analyzeMatchups({ ...input, openingCheck })
}
