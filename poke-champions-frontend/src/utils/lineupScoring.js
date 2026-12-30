// Estimate each split from cached matchups. No damage calculations in the
// 90 doubles (or 60 singles) candidates × three styles ranking loop.
const average = xs => xs.reduce((sum, x) => sum + x, 0) / xs.length
const clamp = x => Math.max(0, Math.min(1, x))
const damage = d => clamp((d.attack?.avgPct ?? 0) / 100)
const pressure = d => d.attack ? (0.4 + 0.6 * d.first) / d.attack.turns : 0

// A reserve can switch in early. Include zero losses and never count a
// benched Pokémon. Only value damage up to the target's remaining full HP.
export function projectReserve(duels, pickCount, evaluate) {
  const samples = pickCount === 4 ? [0.15, 0.35, 0.35, 0.15] : [0.2, 0.5, 0.3]
  const late = samples.map((weight, n) => ({ weight, duels: n ? evaluate(n) : duels }))
  const expected = (i, value) => late.reduce((sum, x) => sum + x.weight * value(x.duels[i]), 0)
  const cells = duels.map((base, i) => ({
    score: expected(i, d => d.score),
    pressure: expected(i, pressure),
    damageGain: Math.max(0, expected(i, damage) - damage(base)),
  }))
  const gain = average(cells.map((cell, i) => clamp(
    2 * cell.damageGain + Math.max(0, cell.score - duels[i].score) +
    Math.max(0, cell.pressure - pressure(duels[i])),
  )))
  return { cells, gain: gain < 1e-9 ? 0 : gain }
}

// A support move needs a partner who actually benefits. Keep negative speed
// changes here so Trick Room cannot earn full credit on a mixed-speed team.
export function supportLink(source, target, key, boosted, weight) {
  const deltas = target.duels.map((base, i) => {
    const after = boosted[i] || base
    const score = after.score - base.score
    const tempo = base.attack && after.attack ? after.first - base.first : 0
    const impact = score + tempo + damage(after) - damage(base)
    return { score, tempo, pressure: pressure(after) - pressure(base),
      durability: ((after.threat?.turns ?? 5) - (base.threat?.turns ?? 5)) / 4, impact }
  })
  return { from: source.index, to: target.index, key, weight, deltas,
    benefit: weight * average(deltas.map(d => d.impact)) }
}

export function supportTiming(link, leads) {
  if (leads.has(link.to)) return leads.has(link.from) ? 1 : 0
  // Short-lived cover cannot protect a partner who hasn't entered yet.
  if (leads.has(link.from)) return link.key === 'cover' ? 0 : 0.5
  return 0.25
}

function project(row, team, leads, excluded) {
  const reserve = leads.has(row.index) ? null : row.reserve
  const links = (row.links || []).filter(link => team.has(link.from) && !excluded.has(link.key))
  return row.duels.map((base, i) => {
    // Only the best available support for a metric counts. Do not stack
    // multiple actions from the same partner or assume both leads set up.
    const gain = metric => links.reduce((best, link) =>
      Math.max(best, supportTiming(link, leads) * link.weight * link.deltas[i][metric]), 0)
    const late = reserve?.cells[i]
    return {
      score: Math.min(1, (late?.score ?? base.score) + gain('score')),
      pressure: clamp((late?.pressure ?? pressure(base)) + gain('pressure')),
      durability: clamp(((base.threat?.turns ?? 5) - 1) / 4 + gain('durability')),
    }
  })
}

function summarize(rows) {
  return rows[0].map((_, i) => {
    const cells = rows.map(row => row[i])
    const scores = cells.map(c => c.score).sort((a, b) => b - a)
    const hits = cells.map(c => c.pressure).sort((a, b) => b - a)
    return {
      best: scores[0], backup: scores[1] ?? scores[0], mean: average(scores),
      durability: average(cells.map(c => c.durability)),
      pressure: hits[0] + 0.5 * (hits[1] ?? hits[0]) + 0.3 * average(hits),
    }
  })
}

function styles(columns) {
  return {
    balanced: average(columns.map(c => c.best + 0.4 * c.backup + 0.3 * c.mean)),
    safe: average(columns.map(c => c.best + 0.6 * c.backup + 0.8 * c.durability)) +
      0.8 * Math.min(...columns.map(c => c.best)),
    aggressive: average(columns.map(c => c.pressure)),
  }
}

// Original style scales keep the 0.25 alternative-plan tolerance meaningful.
// Columns: overall coverage, opening pair, closing power, transition.
const STYLES = {
  balanced:   { scale: 1.7, singles: [0.55, 0.20, 0.15, 0.10], doubles: [0.40, 0.25, 0.20, 0.15] },
  safe:       { scale: 3.2, singles: [0.50, 0.25, 0.15, 0.10], doubles: [0.45, 0.20, 0.25, 0.10] },
  aggressive: { scale: 1.8, singles: [0.45, 0.30, 0.15, 0.10], doubles: [0.40, 0.30, 0.15, 0.15] },
}

// Matchups already include the best support delta. Only half of the
// additional tempo bonus is credited (M9 benchmark, see docs/advisor-m9.md).
const SUPPORT_BONUS = 0.5
const FAST = new Set(['tailwind', 'paralysis', 'speedDrop'])
const ROOM = new Set(['trickRoom'])
const NONE = new Set()

// Compare coherent speed plans. A team may know both options, but the
// opening and its projected follow-up must use the same speed order.
export function speedRoutes(leads) {
  const effects = leads.flatMap(row => row.fighter.supports)
  return effects.includes('trickRoom') && effects.some(key => FAST.has(key)) ? [ROOM, FAST] : [NONE]
}

export function scoreLineup(combo, leads, firePenalty, projectPositions = true, excluded = NONE) {
  const team = new Set(combo.map(r => r.index))
  const front = new Set(leads.map(r => r.index))
  const back = combo.filter(r => !front.has(r.index))
  const cells = new Map(combo.map(r => [r.index, project(r, team, front, excluded)]))
  const columns = rows => summarize(rows.map(r => cells.get(r.index)))
  const overall = styles(columns(combo))
  const opening = columns(leads)
  const leadScores = styles(opening)
  const risk = leads.length === 1 ? 0.3 * Math.min(...opening.map(c => c.best)) : -firePenalty

  // One action per setter. The same effect may help both a current partner
  // and later entrants, but reserves only get partial credit for its duration.
  const setup = []
  for (const lead of leads) {
    const effects = new Map()
    for (const row of combo) {
      for (const link of row.links || []) {
        if (link.from !== lead.index || excluded.has(link.key)) continue
        const effect = effects.get(link.key) || { from: lead.index, key: link.key, now: 0, later: 0 }
        if (front.has(row.index)) effect.now += link.benefit
        else effect.later += supportTiming(link, front) * link.benefit
        effects.set(link.key, effect)
      }
    }
    const best = [...effects.values()].sort((a, b) => (b.now + b.later) - (a.now + a.later))[0]
    if (!best || best.now + best.later <= 0) continue
    // Count a shared field effect once, even if both leads know the move.
    const previous = setup.findIndex(e => e.key === best.key)
    if (previous < 0) setup.push(best)
    else if (best.now + best.later > setup[previous].now + setup[previous].later) setup[previous] = best
  }
  const immediate = clamp(setup.reduce((sum, e) => sum + e.now, 0))
  const carry = clamp(setup.reduce((sum, e) => sum + e.later, 0))
  // A lead must survive the opening or switch out to collect a late boost.
  // Discount that opportunity in proportion to the actual damage/KO gain.
  const missedGain = Math.max(...leads.map(row => row.reserve?.gain ?? 0))
  const closing = average(back.map(row => {
    const attacks = cells.get(row.index)
    const cleanup = average(attacks.map((c, i) => {
      const priority = row.duels[i].attack?.priority
      const bonus = row.cleanupBoost?.[i] ? 0.2 : 0
      return clamp(c.pressure * ((priority ? 1 : 0.7) + bonus))
    }))
    return 0.45 * cleanup + 0.55 * (row.reserve?.gain ?? 0)
  })) - 0.8 * missedGain
  // Reward a reliable answer to a lead weakness, without rewarding a worse lead.
  const reserves = columns(back)
  const transition = average(opening.map((c, i) => Math.min(0, c.best + Math.max(0, reserves[i].best))))
  const scores = {}
  for (const [key, { scale, singles, doubles }] of Object.entries(STYLES)) {
    const [teamW, leadW, backW, linkW] = leads.length === 1 ? singles : doubles
    const lead = leadScores[key] + risk
    // The separate squad grid supplies observed cells only, no projected
    // phases. Preserve its original team scores and rank leads within a team.
    scores[key] = projectPositions
      ? teamW * overall[key] + leadW * (lead + scale * SUPPORT_BONUS * immediate) +
        scale * (backW * closing + linkW * (transition + SUPPORT_BONUS * carry))
      : overall[key]
    leadScores[key] = lead
  }
  return { combo, leads, scores, leadScores, setup, cells, excluded }
}
