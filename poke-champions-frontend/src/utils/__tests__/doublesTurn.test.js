import { describe, expect, it } from 'vitest'
import { battleProfile, damageQuery } from '../checkupBattle'
import { analyzeColumn, squadPlans } from '../squadAnalysis'
import { autoOrders, focusDamage, legalPairs, movesFor, rankLeads, simulateTurn, supportDeltas } from '../doublesTurn'

const move = (name,power=0,type='normal',category=power?'PHYSICAL':'STATUS') => ({name,power,type,category})
const attack = move('body-slam',85)
const eq = move('earthquake',100,'ground')
const help = move('helping-hand')
const wind = move('tailwind')
const guard = move('protect')
const fake = move('fake-out',40)
const hit = move('tackle',40)
const heavy = move('giga-impact',250)
const pick = (i,extra={},stats={}) => battleProfile({
  pokemon:{ apiName:'mon-'+i,nationalDexNumber:i,types:['normal'],hp:80,attack:100,
    defense:80,specialAttack:100,specialDefense:80,speed:120-i*12,...stats },
  moves:[attack],...extra,
})
const team = [1,2,3,4].map(i=>pick(i))
const orders = (a=attack,b=attack,c=hit,d=hit) => [a,b,c,d].map((move,i) => ({ move,target:i<2?2:0 }))
const action = (turn,i) => turn.log.find(r=>r.i===i)
const damage = (turn,i) => action(turn,i).hits[0].damage
const query = h => JSON.parse(Buffer.from(damageQuery(h).calc,'base64url').toString())

describe('paired damage', () => {
  it('matches all 256 independent rolls and caps HP loss', () => {
    const pairOrders = orders(attack,move('double-edge',120))
    const turn = simulateTurn(team,pairOrders)
    const rolls = [0,1].map(i=>action(turn,i).hits[0].hit.result.rolls)
    const sums = rolls[0].flatMap(a=>rolls[1].map(b=>Math.min(155,a+b)))
    const pair = focusDamage(team,pairOrders,'normal',2)
    expect(pair).toMatchObject({min:Math.min(...sums),max:Math.max(...sums),
      chance:sums.filter(n=>n===155).length/256,first:0})
    expect(pair.chance).toBeGreaterThan(0)
    expect(pair.chance).toBeLessThan(1)
    expect(focusDamage(team,orders(),'room',2).first).toBe(1)
  })
  it('does not combine support actions or split attacks', () => {
    const split = orders()
    split[1].target=3
    expect(focusDamage(team,split,'normal',2)).toBeNull()
    expect(focusDamage(team,orders(help),'normal',2)).toBeNull()
  })
  it.each([{ability:'sturdy'},{heldItem:'focus-sash'}])('breaks full-HP survival with a second attack %o',extra => {
    const squad=[team[0],team[1],pick(3,extra),team[3]]
    const turn = simulateTurn(squad,orders(heavy,hit))
    expect(damage(turn,0)).toBe(154)
    expect(damage(turn,1)).toBe(1)
    expect(action(turn,2).reason).toBe('fainted')
    expect(focusDamage(squad,orders(heavy,hit),'normal',2).chance).toBe(1)
  })
  it('does not apply Multiscale twice', () => {
    const squad = [...team]
    squad[2]=pick(3,{ability:'multiscale'})
    const turn = simulateTurn(squad,orders())
    expect(damage(turn,1)).toBeGreaterThan(1.8*damage(turn,0))
    expect(focusDamage(squad,orders(),'normal',2).min).toBe(
      action(turn,0).hits[0].hit.result.min+action(turn,1).hits[0].hit.result.min)
  })
  it('consumes a resist berry only once and records new HP in the handoff', () => {
    const squad=[team[0],team[1],pick(3,{heldItem:'chilan-berry'}),team[3]]
    const turn=simulateTurn(squad,orders())
    const second=action(turn,1).hits[0].hit
    expect(action(turn,0).hits[0].hit.result.berryActivated).toBe(true)
    expect(second.d.item).toBeNull()
    expect(second.result.curHp).toBe(155-damage(turn,0))
    expect(query(second).d.hp).toBeLessThan(100)
  })
  it('keeps immunity distinct from a KO', () => {
    const squad=[team[0],team[1],pick(3,{}, {types:['ghost']}),team[3]]
    expect(focusDamage(squad,orders(),'normal',2)).toMatchObject({chance:0,min:0,max:0})
  })
})

describe('turn one', () => {
  it('reorders remaining actions after Tailwind and reverses speed in Trick Room', () => {
    const squad=[team[0],pick(2,{}, {speed:48}),team[2],team[3]]
    expect(simulateTurn(squad,orders(wind)).log.map(r=>r.i)).toEqual([0,1,2,3])
    expect(simulateTurn(squad,orders(),'room').log.map(r=>r.i)).toEqual([1,3,2,0])
    expect(simulateTurn(squad,orders(move('trick-room'))).log.at(-1).i).toBe(0)
  })
  it('distinguishes priority from speed, Protect and Fake Out', () => {
    const turn = simulateTurn(team,orders(fake,hit,guard))
    expect(turn.log[0].i).toBe(2)
    expect(turn.hp[2]).toBe(155)
    expect(action(turn,0).hits[0].reason).toBe('guard')
    expect(action(simulateTurn(team,orders(fake)),2).reason).toBe('flinch')
    const squad=[team[0],team[1],pick(3,{ability:'inner-focus'}),team[3]]
    expect(action(simulateTurn(squad,orders(fake)),2).reason).not.toBe('flinch')
  })
  it('applies Helping Hand and Friend Guard, including the damage link', () => {
    const squad=[team[0],team[1],team[2],pick(4,{ability:'friend-guard'})]
    const boosted = simulateTurn(squad,orders(help))
    expect(damage(boosted,1)).toBeGreaterThan(damage(simulateTurn(squad,orders(null)),1))
    const effects = supportDeltas(action(boosted,1).hits[0].hit,7)
    expect(effects.find(e => e.key==='helpingHand').amount).toBeGreaterThan(0)
    expect(effects.find(e => e.key==='friendGuard').amount).toBeLessThan(0)
    expect(query(action(boosted,1).hits[0].hit).f.s).toMatchObject({
      attacker:{helpingHand:true},defender:{friendGuard:true},
    })
  })
  it('uses four active abilities for weather, speed and Intimidate', () => {
    const squad=[pick(1,{ability:'drizzle'}),pick(2,{ability:'swift-swim'}),team[2],pick(4,{ability:'intimidate'})]
    const turn = simulateTurn(squad,orders())
    expect(turn.field.weather).toBe('rain')
    expect(turn.speeds[1]).toBe(232)
    expect(action(turn,0).hits[0].hit.a.rank).toBe(-1)
  })
  it('handles both redirection and attacks that hit both foes', () => {
    const turn = simulateTurn(team,orders(attack,eq,hit,move('follow-me')))
    expect(action(turn,0).hits[0]).toMatchObject({j:3,redirected:true})
    expect(action(turn,1).hits.map(h=>h.j)).toEqual([2,3,0])
    expect(action(turn,1).hits[0].hit.result.spread).toBe(true)
  })
  it('checks friendly fire, immunities and Wide Guard', () => {
    const squad=[team[0],pick(2,{ability:'telepathy'}),team[2],team[3]]
    const turn=simulateTurn(squad,orders(eq,hit,move('wide-guard')))
    expect(action(turn,0).hits.map(h=>h.reason)).toEqual(['guard','guard','immune'])
  })
  it('does not let an already defeated attacker act and changes targets', () => {
    const turn = simulateTurn(team,orders(heavy))
    expect(action(turn,2).reason).toBe('fainted')
    expect(action(turn,1).hits[0].j).toBe(3)
  })
  it('respects the selected damage roll', () => {
    expect(damage(simulateTurn(team,orders(),'normal',0),0)).toBeLessThan(damage(simulateTurn(team,orders(),'normal',15),0))
  })
})

describe('lead ranking and back line', () => {
  const own = Array.from({length:6},(_,i)=>pick(i+1,{moves:[attack,guard,wind]}))
  const foes = [pick(7),pick(8)]
  it('tests 15 pairs, uses known moves and leaves inputs untouched', () => {
    const before=JSON.stringify(own)
    const ranked=rankLeads(own,foes,'normal')
    expect(ranked).toHaveLength(15)
    expect(ranked[0].score).toBeGreaterThanOrEqual(ranked.at(-1).score)
    expect(movesFor(own[0])).toHaveLength(3)
    expect(autoOrders(ranked[0].team,'normal',3)[0].target).toBe(3)
    expect(JSON.stringify(own)).toBe(before)
  })
  it('excludes duplicate species, duplicate allied items, unavailable members and two Mega forms', () => {
    expect(legalPairs([team[0],team[0],null])).toEqual([])
    expect(legalPairs([pick(1,{heldItem:'life-orb'}),pick(2,{heldItem:'life-orb'})])).toEqual([])
    expect(legalPairs([pick(1,{}, {mega:true}),pick(2,{}, {mega:true})])).toEqual([])
    expect(rankLeads(own,[])).toEqual([])
  })
  it('does not reward missing data', () => {
    const blank = pick(9,{moves:[]})
    expect(rankLeads(own,[blank,team[2]])[0].score).toBeNull()
    expect(rankLeads([blank,team[0]],foes)[0].score).toBeNull()
  })
  it('locks both leads while comparing legal reserves', () => {
    const columns=foes.map(f=>analyzeColumn(own,f,'double'))
    const plans=squadPlans(own,columns,'double',[3,5])
    expect(plans.length).toBeGreaterThan(0)
    for (const p of plans) {
      expect(p.leads.map(r=>r.index)).toEqual([3,5])
      expect(p.back).toHaveLength(2)
    }
    expect(squadPlans(own,columns,'double',[1,1])).toEqual([])
    expect(squadPlans(own,columns,'double',[2,9])).toEqual([])
  })
})
