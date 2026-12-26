import { describe, expect, it } from 'vitest'
import { checkDamage, liveProfile, rivalSpeed, speedBuild, speedPlan } from '../buildGoals'
import { makeDamageScenario } from '../damageInputs'
import { SPEED_SPREADS } from '../speedTiersCalc'

const shark = { apiName: 'garchomp', hp: 108, attack: 130, defense: 95, specialAttack: 80, specialDefense: 85, speed: 102, types: ['dragon','ground'] }
const cat = { apiName: 'incineroar', hp: 95, attack: 115, defense: 90, specialAttack: 80, specialDefense: 90, speed: 60, types: ['fire','dark'] }
const eq = { name: 'earthquake', category: 'PHYSICAL', type: 'ground', power: 100 }
const member = { nature: 'serious', statPoints: { speed: 0 }, moves: [eq] }
const rules = { myRank: 0, foeRank: 0, myMult: 1, foeMult: 1, reverse: false }
const field = { format: 'singles', sides: { attacker: {}, defender: {} } }

describe('speed goals', () => {
  it('matches the four comparison spreads and custom investment', () => {
    expect(SPEED_SPREADS.map(s => rivalSpeed(cat, speedBuild(cat, s)))).toEqual([123,112,80,72])
    expect(rivalSpeed(cat, speedBuild(cat, { nature:11, sps:15 }))).toBe(104)
  })
  it('does not count a tie as moving first', () => {
    expect(speedPlan(member, shark, 122, rules)).toMatchObject({ pass:false, best:1, projected:123 })
    expect(speedPlan(member, shark, 123, rules).best).toBe(2)
  })
  it('uses the actual nature, floors stage before multiplier, and finds savings', () => {
    const fast = { nature:'jolly', statPoints:{ speed:32 } }
    expect(speedPlan(fast, shark, 134, rules)).toMatchObject({ best:1, pass:true })
    expect(speedPlan(member, shark, 122, { ...rules, myRank:-1, myMult:1.5 })).toMatchObject({ current:121, best:1 })
  })
  it('distinguishes insufficient points from unreachable speed', () => {
    const full = { ...member, statPoints:{ speed:1, hp:1, attack:32, defense:32 } }
    expect(speedPlan(full, shark, 124, rules)).toMatchObject({ best:3, shortage:2, cap:1 })
    expect(speedPlan(full, shark, 154, rules)).toMatchObject({ best:null, projected:154 })
    expect(full.statPoints.speed).toBe(1)
  })
  it('drops only the necessary points for Trick Room', () => {
    const slow = { ...rules, reverse:true, foeMult:2 }
    expect(speedPlan({ ...member, statPoints:{speed:32} }, shark, 70, slow).best).toBe(17)
    expect(speedPlan(member, shark, 70, slow).best).toBe(0)
    expect(speedPlan(member, shark, 61, slow).best).toBeNull()
  })
})

describe('damage goals', () => {
  const a = liveProfile(member, shark, 'attacker')
  const d = liveProfile(member, cat, 'defender')
  const scenario = makeDamageScenario(a, d, field, eq)
  it('uses the current attack spread without changing the saved matchup', () => {
    const goal = { scenario, kind:'ko' }
    const high = { ...member, nature:'adamant', statPoints:{attack:32} }
    expect(checkDamage(goal, member, shark).pass).toBe(false)
    expect(checkDamage(goal, high, shark).pass).toBe(true)
    expect(checkDamage(goal, { ...high, moves:[] }, shark)).toMatchObject({ pass:false, missing:true })
    expect(scenario.attacker.stats.atk).toBe(150)
    expect(checkDamage(goal, member, cat)).toBeNull()
  })
  it('requires surviving even the largest roll and respects HP and immunity', () => {
    const goal = { scenario, kind:'survive' }
    expect(checkDamage(goal, member, cat).pass).toBe(false)
    const bulky = { ...member, statPoints:{hp:32, defense:32} }
    expect(checkDamage(goal, bulky, cat).pass).toBe(true)
    const weakened = { ...goal, scenario:makeDamageScenario(a, { ...d, hpPct:30 }, field, eq) }
    expect(checkDamage(weakened, bulky, cat).pass).toBe(false)
    expect(checkDamage(weakened, { ...bulky, ability:'levitate' }, cat).pass).toBe(true)
  })
})
