import { describe, expect, it } from 'vitest'
import { battleProfile, damageQuery } from '../checkupBattle'
import { analyzeMatchups } from '../battleMatchup'
import { analyzeColumn, squadPlans } from '../squadAnalysis'
import { projectReserves, compareSwitches, forecast, prepareRound, recommendOrders, remaining, reserveGroups, roundMoves, startSequence } from '../doublesBattle'

const move = (name,power=0,type='normal') => ({name,power,type,category:power?'PHYSICAL':'STATUS'})
const tackle = move('tackle',40)
const knockout = move('giga-impact',400)
const protect = move('protect')
const roster = (i,extra={},types=['normal']) => battleProfile({
  pokemon:{apiName:'mon-'+i,nationalDexNumber:i,types,hp:80,attack:100,
    defense:80,specialAttack:100,specialDefense:80,speed:120-i*12},
  moves:[tackle,protect],...extra,
})
const team = [1,2,3,4].map(i=>roster(i))
const orders = (...moves) => Array.from({length:4},(_,i)=>({move:moves[i],target:i<2?2:0}))
const start = () => startSequence(team,[[roster(5),roster(6)],[roster(7),roster(8)]])
const hit = (turn,i=0) => turn.log.find(row=>row.i===i).hits[0]
const action = (turn,i) => turn.log.find(row=>row.i===i)
const condition = (state,i,status) => prepareRound(state,{}, { [i]:{status} }).state
const skip = state => forecast(state,orders()).next

describe('draft and switch strategy',()=>{
  it('prioritizes recommended legal reserves and handles incomplete teams',()=>{
    const pool = [...team,roster(5),roster(6)]
    expect(reserveGroups(pool,[0,1],[4,5])[0]).toEqual([4,5])
    expect(reserveGroups([team[0],null,team[1]],[0,2])).toEqual([[]])
    const orb = {heldItem:'life-orb'}
    const sameItem = [roster(1,orb),roster(2),roster(3,orb),roster(4)]
    expect(reserveGroups(sameItem,[0,1])).toEqual([[3]])
    expect(reserveGroups(sameItem,[0,1],[],false)).toEqual([[2,3]])
  })
  it('switches before attacks, preserves stored HP and status, and prevents a free action',()=>{
    const s = condition(start(),0,'poison')
    s.units[0].hp = 91
    const turn = forecast(s,[{swap:4},{},{move:tackle,target:0},{}])
    expect(turn.next.units[4]).toMatchObject({hp:91,status:'poison'})
    expect(turn.next.units[0].hp).toBeLessThan(155)
    expect(action(turn,0)).toBeUndefined()
    expect(hit(turn,2).hit.d.pokemon.apiName).toBe('mon-5')
    const back = forecast(turn.next,[{swap:4},{},{},{}])
    expect(back.next.units[0]).toMatchObject({hp:72,status:'poison'})
    expect(s.units[0].hp).toBe(91)
    expect(s.units[4].hp).toBe(155)
  })
  it('rejects illegal double switches and enemy or fainted reserves',()=>{
    const s = start()
    expect(()=>forecast(s,[{swap:4},{swap:4},{},{}])).toThrow()
    expect(()=>forecast(s,[{swap:6},{},{},{}])).toThrow()
    s.units[4].hp=0
    expect(()=>forecast(s,[{swap:4},{},{},{}])).toThrow()
  })
  it('replaces two fainted slots before the next turn and grants both actions',()=>{
    const s=start()
    s.units[0].hp=s.units[1].hp=0
    const {state,entries}=prepareRound(s,{0:5,1:4})
    expect(entries.map(e=>e.k)).toEqual([5,4])
    expect(remaining(state)).toEqual([2,4])
    const turn=forecast(state,orders(tackle,tackle))
    expect(turn.log).toHaveLength(4)
    expect(hit(turn).damage).toBeGreaterThan(0)
    expect(s.units[0].hp).toBe(0)
  })
  it('ends when no reserves remain and only targets occupied seats',()=>{
    const s=startSequence(team)
    s.units[2].hp=0
    expect(recommendOrders(s)[0].target).toBe(3)
    const turn=forecast(s,orders(knockout))
    expect(turn.finished).toBe(true)
    expect(turn.alive).toEqual([2,0])
    expect(hit(turn).j).toBe(3)
  })
  it('replays the same attacks and favors an immune switch over taking a KO',()=>{
    const s=startSequence(team,[[roster(5,{},['ghost']),roster(6)],[]])
    const plan=orders(null,null,knockout)
    const before=JSON.stringify(s)
    const baseline=forecast(s,plan)
    const best=compareSwitches(s,plan,7,baseline)[0]
    expect(best).toMatchObject({i:0,k:4,stay:0,incoming:155,alive:[4,2]})
    expect(best.improvement).toBeGreaterThan(0)
    expect(JSON.stringify(s)).toBe(before)
  })
  it('applies entry effects only on entry and clears temporary ranks on retreat',()=>{
    const s=startSequence(team,[[roster(5,{ability:'intimidate'})],[roster(6,{ability:'drizzle'})]])
    const turn=forecast(s,[{swap:4},{},{swap:5},{}])
    expect(turn.next.field.weather).toBe('rain')
    expect(turn.next.units[2].ranks.physical).toBe(-1)
    expect(skip(turn.next).units[2].ranks.physical).toBe(-1)
    const back=forecast(turn.next,[{},{},{swap:5},{}])
    expect(back.next.units[2].ranks.physical).toBe(0)
    expect(back.next.units[5].ranks.physical).toBe(0)
  })
})

describe('persistent effects and damage handoff',()=>{
  it('propagates burn, HP and paralysis to the calculator and speed ordering',()=>{
    const s=condition(condition(start(),0,'burn'),2,'paralyze')
    s.units[2].hp=100
    const turn=forecast(s,orders(tackle))
    expect(hit(turn).damage).toBeLessThan(hit(forecast(start(),orders(tackle))).damage)
    expect(turn.speeds[2]).toBe(Math.floor(team[2].fighter.stats.spe/2))
    const calc=JSON.parse(Buffer.from(damageQuery(hit(turn).hit).calc,'base64url').toString())
    expect(calc.a.st).toBe('burn')
    expect(calc.d.st).toBe('paralyze')
    expect(Math.floor(calc.d.hp*155/100)).toBe(100)
    expect(turn.next.units[0].hp).toBe(146)
  })
  it('handles paralysis immediately, supports a skipped action for one turn only',()=>{
    const s=start()
    const turn=forecast(s,orders(move('thunder-wave'),null,tackle,tackle))
    expect(turn.log.map(r=>r.i)).toEqual([0,3,2,1])
    expect(turn.next.units[2].status).toBe('paralyze')
    const stopped=prepareRound(turn.next,{}, {2:{status:'paralyze',stopped:true}})
    const blocked=forecast(stopped.state,orders(null,null,tackle))
    expect(action(blocked,2).reason).toBe('paralyze')
    expect(hit(forecast(blocked.next,orders(null,null,tackle)),2).damage).toBeGreaterThan(0)
  })
  it('respects powder, terrain, typing and protection against status moves',()=>{
    const spore=move('spore')
    expect(roundMoves(roster(7,{moves:[spore]}))).toEqual([spore])
    for (const [target,m] of [[roster(3,{},['grass']),spore],[roster(3,{ability:'misty-surge'}),spore],
      [roster(3,{},['fire']),move('will-o-wisp')],[roster(3,{},['steel']),move('toxic')]]) {
      const s=startSequence([team[0],team[1],target,team[3]])
      expect(forecast(s,orders(m)).next.units[2].status).toBeNull()
    }
    expect(hit(forecast(start(),orders(spore,null,protect))).reason).toBe('guard')
  })
  it.each(['sleep','freeze'])('blocks two actions then clears %s',status=>{
    let s=condition(start(),0,status)
    for (let n=0;n<2;n++) {
      const step=forecast(s,orders(tackle))
      expect(action(step,0).reason).toBe(status)
      s=step.next
    }
    const step=forecast(s,orders(tackle))
    expect(hit(step).damage).toBeGreaterThan(0)
    expect(step.next.units[0].status).toBeNull()
  })
  it('escalates toxic damage then resets its counter on withdrawal',()=>{
    const s=forecast(start(),orders(move('toxic'))).next
    expect(s.units[2]).toMatchObject({hp:146,count:1,status:'toxic'})
    const two=skip(s)
    expect(two.units[2].hp).toBe(128)
    const away=forecast(two,[{},{},{swap:6},{}]).next
    expect(away.units[6]).toMatchObject({hp:128,count:0,status:'toxic'})
    expect(forecast(away,[{},{},{swap:6},{}]).next.units[2].hp).toBe(119)
  })
  it('counts down both sides, weather, terrain and room without restarting them',()=>{
    const s=startSequence([roster(1,{ability:'drizzle'}),team[1],roster(3,{ability:'grassy-surge'}),team[3]],[[],[]],'room')
    const one=forecast(s,orders(move('tailwind'),move('reflect'),move('tailwind')))
    expect(one.next.sides[0]).toEqual({wind:3,reflect:4})
    expect(one.next.sides[1].wind).toBe(3)
    expect(one.next.clock).toEqual({room:4,weather:4,terrain:4})
    const four=skip(skip(skip(one.next)))
    expect(four.sides[0]).toEqual({reflect:1})
    const five=forecast(four,orders())
    expect(five.expired.map(e=>e.name)).toEqual(['reflect','rain','grassy','room'])
    expect(five.next.field).toEqual({weather:null,terrain:null})
    expect(five.next.clock.room).toBe(0)
  })
  it('settles a double knockout and distinguishes a draw from forced replacements',()=>{
    const state=startSequence(team)
    state.units[0].hp=state.units[2].hp=0
    state.units[1].hp=state.units[3].hp=4
    const turn=forecast(condition(condition(state,1,'poison'),3,'burn'),orders())
    expect(turn.finished).toBe(true)
    expect(turn.alive).toEqual([0,0])
    expect(turn.end.map(e=>e.amount)).toEqual([-4,-4])
  })
  it('applies a spread status and lets a Lum Berry cure only its holder',()=>{
    const state=startSequence([...team.slice(0,2),roster(3,{heldItem:'lum-berry'}),team[3]])
    const turn=forecast(state,orders(move('poison-gas')))
    expect(turn.next.units[2]).toMatchObject({item:null,status:null,hp:155})
    expect(turn.next.units[3]).toMatchObject({status:'poison',hp:136})
    expect(turn.actions).toEqual([{i:2,key:'cured'}])
  })
  it('applies residual effects in phases and never heals a fainted combatant',()=>{
    const s=startSequence([roster(1,{heldItem:'leftovers'}),roster(2,{ability:'sand-stream'}),
      roster(3,{ability:'grassy-surge'}),roster(4,{ability:'magic-guard'})])
    s.units[0].hp=4
    const step=forecast(s,orders())
    expect(step.next.units[0].hp).toBe(0)
    expect(step.end.filter(e=>e.i===0)).toEqual([{i:0,key:'sand',amount:-4}])
    expect(step.end.filter(e=>e.i===1).map(e=>e.amount)).toEqual([-9,9])
    expect(step.end.filter(e=>e.i===3)).toEqual([])
  })
  it('consumes a berry once, persists the item loss and records recoil',()=>{
    const s=startSequence([roster(1,{heldItem:'life-orb'}),team[1],roster(3,{heldItem:'sitrus-berry'}),team[3]])
    s.units[2].hp=105
    const one=forecast(s,orders(tackle))
    expect(one.actions.map(e=>e.key)).toEqual(['berry','orb'])
    expect(one.next.units[2].item).toBeNull()
    expect(forecast(one.next,orders(tackle)).actions.map(e=>e.key)).toEqual(['orb'])
  })
  it('does not carry one-turn guards or permit repeat Fake Out',()=>{
    const fake=move('fake-out',40)
    const s=forecast(start(),orders(fake,null,protect)).next
    const next=forecast(s,orders(fake,tackle,protect))
    expect(action(next,0).reason).toBe('failed')
    expect(action(next,2).reason).toBe('failed')
    expect(hit(next,1).damage).toBeGreaterThan(0)
  })
})

describe('three-turn reserve projections and selection handoff',()=>{
  const pool = [...team,roster(5),roster(6)]
  const rivals = [roster(7),roster(8)]
  const both = [...team.slice(0,2),...rivals]
  it('compares all six combinations using the same opening without modifying either roster',()=>{
    const before=JSON.stringify([pool,rivals])
    const groups=reserveGroups(pool,[0,1])
    const ranking=projectReserves(both,pool,groups,[],'normal',orders(tackle,tackle,tackle,tackle),{},7)
    expect(ranking).toHaveLength(6)
    expect(ranking[0].score).toBeGreaterThanOrEqual(ranking[5].score)
    expect(ranking[0].hp.every(n=>n>=0 && n<=100)).toBe(true)
    expect(JSON.stringify([pool,rivals])).toBe(before)
  })
  it('leaves missing moves unranked and stops a projection on the last KO',()=>{
    const mixed=[...pool,roster(9,{moves:[]})]
    const opening=orders(knockout,knockout)
    const ranking=projectReserves(both,mixed,[[4,6],[2,3]],[],'normal',opening,{},7)
    expect(ranking[0]).toMatchObject({index:1,alive:[4,0],hp:[100,0]})
    expect(ranking[1].score).toBeNull()
  })
  it('locks the selected four in the checkup, advisor and subsequent recommended leads',()=>{
    const columns=rivals.map(p=>analyzeColumn(pool,p,'double','normal'))
    const input={format:'doubles',myTeam:pool.map(p=>p.member),opponentTeam:rivals.map(p=>p.member)}
    for (const pinned of [[0,1,2,4],[1,0,5,3]]) {
      const checkup=squadPlans(pool,columns,'double',pinned)
      const advisor=analyzeMatchups({...input,pinned})
      expect(advisor.canLead(pinned)).toBe(true)
      for (const plans of [checkup,advisor.plans]) {
        expect(plans).toHaveLength(1)
        expect(plans[0].leads.map(r=>r.index)).toEqual(pinned.slice(0,2))
        expect(plans[0].back.map(r=>r.index).sort()).toEqual(pinned.slice(2).sort())
      }
    }
    expect(squadPlans(pool,columns,'double',[0,1,2,2])).toEqual([])
    expect(analyzeMatchups(input).canLead([0,1,2,2])).toBe(false)
  })
})
