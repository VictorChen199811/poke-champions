import { ATTACKER_HP_MOVES, FIXED_DAMAGE_MOVES, SPEED_MOVES } from './damageScenario'
import { SPECIAL_VS_DEFENSE_MOVES } from './damageCalc'
import { battleSpeed, movesFirst, damageCheck } from './goalChecks'

// Keep the shared HP and speed variables until last. Shell Side Arm and Foul
// Play couple the other four stats along SpA → Atk → Def → SpD.
const order = ['specialAttack', 'specialDefense', 'attack', 'defense', 'speed', 'hp']
const code = { hp:'hp', attack:'atk', defense:'def', specialAttack:'spa', specialDefense:'spd', speed:'spe' }

// Each constraint sees exactly the candidate stats its move can depend on.
// Include HP for partial-health attacker effects (e.g. the 1/3 ability boundary).
function dependencies({ kind, scenario }) {
  if (kind === 'speed') return ['speed']
  const { slug, category } = scenario.move
  const attack = kind === 'ko'
  if (FIXED_DAMAGE_MOVES.includes(slug)) return ['hp']
  const keys = []
  if (!attack || scenario.attacker.hpPct !== 100 || ATTACKER_HP_MOVES.includes(slug)) keys.push('hp')
  if (SPEED_MOVES.includes(slug)) keys.push('speed')
  if (slug === 'shell-side-arm') {
    keys.push(...(attack ? ['attack', 'specialAttack'] : ['defense', 'specialDefense']))
  } else if (attack) {
    if (slug === 'body-press') keys.push('defense')
    else if (slug !== 'foul-play') keys.push(category === 'physical' ? 'attack' : 'specialAttack')
  } else {
    if (slug === 'foul-play') keys.push('attack')
    keys.push(category === 'physical' || SPECIAL_VS_DEFENSE_MOVES.includes(slug) ? 'defense' : 'specialDefense')
  }
  return keys
}

function constraint(check, keys, stats, points) {
  const { kind, scenario, rules } = check
  if (kind === 'speed') {
    const target = battleSpeed(check.targetSpeed, rules.foeRank, rules.foeMult)
    return n => movesFirst(battleSpeed(stats.speed[n], rules.myRank, rules.myMult), target, rules.reverse)
  }
  const side = kind === 'ko' ? 'attacker' : 'defender'
  const own = scenario[side]
  const values = { ...own.stats }
  const trial = { ...scenario, [side]: { ...own, stats: values } }
  return () => {
    for (const k of keys) {
      const value = stats[k][points[k]]
      values[code[k]] = k === 'speed' && own.status === 'paralyze' ? Math.floor(value / 2) : value
    }
    return damageCheck(kind, trial)?.pass
  }
}

// Exact min-sum variable elimination. A table is indexed only by the stats
// still needed by that group of constraints. No monotonicity is assumed.
export function optimizeSpread({ current, stats, checks, locks, budget }) {
  if (!checks.length) return { status: 'empty' }
  const invalid = checks.filter(c => c.kind === 'speed' ? !Number.isFinite(c.targetSpeed) : !c.scenario)
  if (invalid.length) return { status: 'unavailable', ids: invalid.map(c => c.id) }
  const missing = checks.filter(c => c.missing)
  if (missing.length) return { status: 'missing', ids: missing.map(c => c.id) }

  const points = { ...current }
  const domains = {}
  for (const k of order) domains[k] = locks.includes(k) ? [current[k]] : stats[k].map((_, i) => i)
  // One point saved outweighs every possible change from the original spread.
  const weight = 1 + order.reduce((sum, k) => sum + stats[k].length - 1, 0)
  const index = keys => {
    let n = 0
    for (const k of keys) n = n * stats[k].length + points[k]
    return n
  }

  const factors = checks.map(check => {
    const keys = dependencies(check)
    const evaluate = constraint(check, keys, stats, points)
    const cache = new Map()
    function cost() {
      const key = index(keys)
      if (!cache.has(key)) cache.set(key, evaluate(points.speed) ? 0 : Infinity)
      return cache.get(key)
    }
    return { keys, cost, id:check.id }
  })

  function solve(input) {
    let remaining = input
    const trace = []
    for (const k of order) {
      const group = remaining.filter(f => f.keys.includes(k))
      remaining = remaining.filter(f => !f.keys.includes(k))
      const keys = order.filter(other => other !== k && group.some(f => f.keys.includes(other)))
      const table = new Map()
      function cost() {
        const key = index(keys)
        if (table.has(key)) return table.get(key).cost
        let best = Infinity
        let choice
        for (const n of domains[k]) {
          let value = n * weight + Math.abs(n - current[k])
          if (value >= best) break
          points[k] = n
          for (const f of group) {
            value += f.cost()
            if (value >= best) break
          }
          if (value < best) {
            best = value
            choice = n
          }
        }
        table.set(key, { cost:best, choice })
        return best
      }
      remaining.push({ keys, cost })
      trace.push(() => { points[k] = table.get(index(keys)).choice })
    }
    if (remaining.some(f => !Number.isFinite(f.cost()))) return null
    for (const restore of trace.reverse()) restore()
    return { ...points }
  }

  const solution = solve(factors)
  if (!solution) {
    // For small sets, identify a conflicting subset so the user can choose
    // what to relax. Reuse all previous damage calculations.
    let conflict = factors
    if (factors.length <= 12) {
      for (const f of factors) {
        const rest = conflict.filter(other => other !== f)
        if (!solve(rest)) conflict = rest
      }
    }
    return { status: 'impossible', ids: conflict.map(f => f.id) }
  }
  const used = order.reduce((sum, k) => sum + solution[k], 0)
  return { status: used > budget ? 'over' : 'ok', points:solution, used }
}
