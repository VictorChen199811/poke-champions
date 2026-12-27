import { describe, expect, it } from 'vitest'
import { evaluateGoal, liveProfile, optimizationInput } from '../buildGoals'
import { makeDamageScenario } from '../damageInputs'
import { optimizeSpread } from '../spreadOptimizer'
import { calcScenario } from '../damageScenario'

const shark = { apiName: 'garchomp', hp: 108, attack: 130, defense: 95, specialAttack: 80, specialDefense: 85, speed: 102, types: ['dragon','ground'] }
const cat = { apiName: 'incineroar', hp: 95, attack: 115, defense: 90, specialAttack: 80, specialDefense: 90, speed: 60, types: ['fire','dark'] }
const eq = { name: 'earthquake', category: 'PHYSICAL', type: 'ground', power: 100 }
const member = { nature: 'serious', statPoints: { speed: 0 }, moves: [eq] }
const rules = { myRank: 0, foeRank: 0, myMult: 1, foeMult: 1, reverse: false }
const field = { format: 'singles', sides: { attacker: {}, defender: {} } }

const ko = {
  id: 'k', kind: 'ko',
  scenario: makeDamageScenario(liveProfile(member, shark, 'attacker'), liveProfile(member, cat, 'defender'), field, eq),
}
const speed = { id:'s', kind:'speed', targetSpeed:136, rules }
function survive(power, type = 'dragon', category = 'PHYSICAL', name = 'dragon-claw') {
  const move = { name, power, type, category }
  const scenario = makeDamageScenario(liveProfile(member, cat, 'attacker'), liveProfile(member, shark, 'defender'), field, move)
  return { id:name, kind:'survive', scenario }
}
function solve(goals, actor = member, locks = []) {
  return optimizeSpread(optimizationInput(actor, shark, goals, locks))
}
function passes(goal, statPoints) {
  return evaluateGoal(goal, { ...member, statPoints }, shark).pass
}

describe('spread optimizer', () => {
  it('minimizes the combined spread and leaves points free without changing the team or saved goals', () => {
    const goals = [speed, ko, survive(190)]
    const actor = { ...member, statPoints:{ attack:32, speed:32, hp:2 } }
    const before = JSON.stringify({ goals, actor })
    const answer = solve(goals, actor)
    expect(answer).toEqual({ status:'ok', used:41, points:{
      hp:0, attack:15, defense:11, specialAttack:0, specialDefense:0, speed:15,
    } })
    expect(goals.every(g => passes(g, answer.points))).toBe(true)
    expect(JSON.stringify({ goals, actor })).toBe(before)
  })

  it('matches exhaustive HP and both defense thresholds for two simultaneous survival targets', () => {
    const phys = survive(210)
    const spec = survive(130, 'ice', 'SPECIAL', 'ice-beam')
    const domain = Array.from({ length:33 }, (_, n) => n)
    let best = Infinity
    for (const hp of domain) {
      const def = domain.find(defense => passes(phys, { hp, defense }))
      const spd = domain.find(specialDefense => passes(spec, { hp, specialDefense }))
      if (def != null && spd != null) best = Math.min(best, hp + def + spd)
    }
    const answer = solve([phys, spec])
    expect(answer.used).toBe(best)
    expect([phys,spec].every(g => passes(g, answer.points))).toBe(true)
  })

  it('prefers an equally efficient spread that needs fewer edits', () => {
    const goal = survive(182)
    for (const statPoints of [{ hp:0, defense:6 }, { hp:2, defense:4 }]) {
      expect(solve([goal], { ...member, statPoints })).toMatchObject({ used:6, points:statPoints })
    }
  })

  it('keeps locked points and reports the true total beyond 66', () => {
    const actor = { ...member, statPoints:{ specialAttack:32 } }
    expect(solve([ko, speed, survive(190)], actor, ['specialAttack']))
      .toMatchObject({ status:'over', used:73, points:{ specialAttack:32 } })
    expect(solve([speed], member, ['speed'])).toEqual({ status:'impossible', ids:['s'] })
  })

  it('rejects ties under normal and reverse speed and isolates conflicting goals', () => {
    const reverse = { ...speed, id:'r', rules:{ ...rules, reverse:true }, targetSpeed:137 }
    expect(solve([speed, ko, reverse])).toEqual({ status:'impossible', ids:['s','r'] })
    expect(solve([speed, { ...reverse, targetSpeed:138 }])).toMatchObject({ status:'ok', used:15 })
    const boosted = { ...speed, rules:{ ...rules, myRank:-1, myMult:1.5 } }
    expect(solve([boosted]).used).toBe(evaluateGoal(boosted, member, shark).best)
  })

  it('never substitutes missing moves, opponents or a different actor', () => {
    expect(solve([])).toEqual({ status:'empty' })
    expect(solve([ko], { ...member, moves:[] })).toEqual({ status:'missing', ids:['k'] })
    expect(solve([{ ...speed, targetSpeed:null }])).toEqual({ status:'unavailable', ids:['s'] })
    expect(solve([{ ...ko, kind:'survive' }])).toEqual({ status:'unavailable', ids:['k'] })
  })

  it('evaluates moves using defense for offense and HP for fixed damage', () => {
    const move = { name:'body-press', type:'fighting', category:'PHYSICAL', power:80 }
    const actor = { ...member, moves:[move] }
    const scenario = makeDamageScenario(liveProfile(actor, shark, 'attacker'), liveProfile(member, cat, 'defender'), field, move)
    scenario.defender.stats.hp = 70
    const goal = { ...ko, scenario }
    const { points } = solve([goal], actor)
    expect(points.defense).toBeGreaterThan(0)
    expect(points.attack).toBe(0)
    expect(evaluateGoal(goal, { ...actor, statPoints:points }, shark).pass).toBe(true)
    const fixed = survive(1, 'fighting', 'SPECIAL', 'final-gambit')
    fixed.scenario.attacker.stats.hp = 190
    expect(solve([fixed])).toMatchObject({ status:'ok', used:8, points:{ hp:8 } })
  })

  it('matches the first turn from the full damage calculator for multi-hit attacks', () => {
    const { scenario } = survive(25, 'ice', 'PHYSICAL', 'icicle-spear')
    scenario.options.hits = 5
    const { min, max, nHits } = calcScenario(scenario)
    expect(nHits).toBe(5)
    expect(calcScenario(scenario, { firstTurnOnly:true })).toMatchObject({ min, max, nHits })
  })
})
