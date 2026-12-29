// A lineup may have several legal sets. Keep the best set for each objective
// until the joint choice is made, so a balanced set cannot displace a better
// offensive set of the same species.
function ranked(plans, objective) {
  const ordered = [...plans].sort((a, b) =>
    b.scores[objective] - a.scores[objective] || b.completeness - a.completeness ||
    a.species.localeCompare(b.species, 'en') || a.key.localeCompare(b.key, 'en'))
  const best = new Map()
  for (const plan of ordered) if (!best.has(plan.species)) best.set(plan.species, plan)
  return [...best.values()]
}

// Search only the verified final beam. A greedy first pick can prevent a
// feasible triple. Maximize the number of pairs that differ by >=2 members,
// then break ties by each direction's rank in order of presentation.
export function selectPlans(plans) {
  if (!plans.length) return []
  const balanced = ranked(plans, 'balanced')
  const hasMatchups = plans[0].evidence.matchup.total > 0
  const directions = ['balanced', 'offense', hasMatchups ? 'counter' : 'alternative'].slice(0, balanced.length)
  const lists = directions.map(d => d === 'balanced' || d === 'alternative' ? balanced : ranked(plans, d))
  const assign = rows => rows.map((plan, i) => ({ ...plan, direction: directions[i] }))
  if (balanced.length === 1) return assign(balanced)
  const [first] = balanced
  const second = lists[1].find(p => p.species !== first.species)
  if (balanced.length === 2) return assign([first, second])

  const sets = balanced.map(p => new Set(p.species.split('|')))
  const far = new Map()
  for (const [i, a] of balanced.entries()) {
    const others = new Set()
    for (const [j, b] of balanced.entries()) {
      let changes = 0
      for (const key of sets[j]) if (!sets[i].has(key)) changes++
      if (changes >= 2) others.add(b.species)
    }
    far.set(a.species, others)
  }
  const wide = (a, b) => Number(far.get(a.species).has(b.species))
  let chosen
  let best = -1
  outer: for (const a of balanced) {
    for (const b of lists[1]) {
      if (a.species === b.species) continue
      const ab = wide(a, b)
      if (ab + 2 <= best) continue
      for (const c of lists[2]) {
        if (c.species === a.species || c.species === b.species) continue
        const score = ab + wide(a, c) + wide(b, c)
        if (score > best) {
          chosen = [a, b, c]
          best = score
          if (best === 3) break outer
        }
      }
    }
  }
  return assign(chosen)
}
