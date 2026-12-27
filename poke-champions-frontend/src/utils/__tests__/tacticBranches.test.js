import { describe,expect,it } from 'vitest'
import { battleProfile } from '../checkupBattle'
import { forecast,prepareRound,recommendOrders,startSequence } from '../doublesBattle'
import { openWorkshop,saveWorkshop,speedQuery,turnEntry } from '../tacticBranches'
import { outcome,rankOrders } from '../tacticAdvice'
import { validReplay } from '../tacticReplay'

const move=(name,power=0)=>({name,type:'normal',category:power?'PHYSICAL':'STATUS',power})
const attack=move('tackle',40)
const knockout=move('giga-impact',500)
const protect=move('protect')
const wind=move('tailwind')
const profile=(i,extra={})=>battleProfile({
  pokemon:{apiName:'mon-'+i,nationalDexNumber:i,types:['normal'],hp:85,attack:105,defense:85,
    speed:125-i*8,specialAttack:75,specialDefense:85},
  moves:[attack,protect,wind,knockout],statPoints:{attack:32,hp:2,speed:32},nature:'jolly',
  title:'PRIVATE TITLE',note:'PRIVATE NOTE',...extra,
})
const start=()=>startSequence([1,2,3,4].map(i=>profile(i)),[[profile(5),profile(6)],[profile(7),profile(8)]])
const round=(prior,orders,roll=7,choices={},conditions={})=>{
  const prepared=prepareRound(prior,choices,conditions)
  return turnEntry(prior,prepared,orders,roll,forecast(prepared.state,orders,roll))
}
const clone=value=>JSON.parse(JSON.stringify(value))
function pair() {
  const fresh=start()
  const first=round(fresh,[{move:knockout,target:2},{move:wind},{move:attack,target:0},{move:attack,target:1}],
    7,{},{1:{status:'toxic'},3:{status:'paralyze',stopped:true}})
  const prior=first.result.next
  const a=round(prior,[{swap:4},{move:protect},{move:attack,target:1},{move:protect}],0,{2:7})
  const b=round(prior,[{move:protect},{move:attack,target:3},{move:wind},{move:attack,target:0}],15)
  const c=round(b.result.next,recommendOrders(b.result.next))
  return {fresh,first,a,b,c}
}

describe('private branch sessions',()=>{
  it('reconstructs unequal timelines, including replacement, switch, timing and status counters',()=>{
    const {fresh,first,a,b,c}=pair()
    const snapshot=clone(saveWorkshop(fresh,'normal',[first,b,c],[first,a],1,1))
    expect(validReplay(snapshot)).toBe(true)
    expect(JSON.stringify(snapshot)).not.toContain('PRIVATE')
    const {series,other,fork,line}=openWorkshop(snapshot)
    expect([fork,line]).toEqual([1,1])
    expect(series.map(x=>x.trace)).toEqual([first.trace,b.trace,c.trace])
    expect(other.map(x=>x.trace)).toEqual([first.trace,a.trace])
    expect(series[0]).toBe(other[0])
    expect(series[1].state.units[2].id).toBe(6)
    expect(other[1].state.units[2].id).toBe(7)
    expect(other[1].result.next.units[0].id).toBe(4)
    expect(series[1].result.next.units[0].id).toBe(0)
    expect(other[1].result.next.units[1].count).toBe(2)
    expect(speedQuery(other[1])).toMatchObject({turn:2,rule:'wind',ally:'mon-5,mon-2'})
    expect(speedQuery(series[1]).opening).toBe(b.result.speeds.join(','))
  })
  it('starts a new fork from the selected replay turn without truncating its original',()=>{
    const {fresh,first,b,c}=pair()
    const snapshot=clone(saveWorkshop(fresh,'normal',[first,b,c],null,-1,0))
    const copy=clone(snapshot)
    const {series,other,fork}=openWorkshop(snapshot,1)
    expect(series).toHaveLength(2)
    expect(other).toHaveLength(3)
    expect(fork).toBe(1)
    forecast(series.at(-1).state,[{swap:4},{},{},{}])
    expect(snapshot).toEqual(copy)
    expect(other.at(-1).trace).toEqual(c.trace)
  })
  it('keeps legacy or incompatible snapshots read-only and rejects illegal actions',()=>{
    const {fresh,first,a}=pair()
    const snapshot=clone(saveWorkshop(fresh,'normal',[first,a],null,-1,0))
    const old=clone(snapshot)
    delete old.lab
    expect(validReplay(old)).toBe(true)
    expect(()=>openWorkshop(old,0)).toThrow()
    expect(()=>openWorkshop(snapshot,2)).toThrow()
    const drift=clone(snapshot)
    drift.turns[0].hp[0]--
    expect(()=>openWorkshop(drift,1)).toThrow()
    snapshot.lab.steps[0].seats[0][4]='unknown'
    expect(()=>openWorkshop(snapshot,0)).toThrow()
  })
})

describe('joint tactical advice',()=>{
  it('holds enemy orders fixed, evaluates two ally actions and protects the working state',async()=>{
    const state=start()
    const baseline=[{move:protect},{move:protect},{move:attack,target:0},{move:attack,target:1}]
    const original=clone(state)
    const ranked=await rankOrders(state,baseline,7)
    expect(ranked.count).toBeGreaterThan(10)
    expect(ranked.best[0].sample.alive).toEqual([4,2])
    expect(ranked.best[0].worst).toBeGreaterThan(ranked.baseline.worst)
    for (const entry of ranked.best) {
      expect(entry.plan.slice(2)).toEqual(baseline.slice(2))
      const scores=[0,7,15].map(roll=>outcome(forecast(state,entry.plan,roll)).score)
      expect(entry.worst).toBe(Math.min(...scores))
      expect(entry.sum).toBe(scores.reduce((a,b)=>a+b))
    }
    expect(clone(state)).toEqual(original)
  })
  it('counts reserve HP, prevents double-booking and can cancel a stale calculation',async()=>{
    const team=[1,2,3,4].map(i=>profile(i,{moves:[]}))
    const state=startSequence(team,[[profile(5)],[]])
    state.units[4].hp=0
    expect(outcome(forecast(state,[{},{},{},{}])).hp).toEqual([67,100])
    state.units[4].hp=100
    const ranked=await rankOrders(state,[{},{},{},{}],0)
    expect(ranked.count).toBe(3)
    expect(ranked.best.every(r=>r.plan[0].swap==null || r.plan[1].swap==null)).toBe(true)
    expect(await rankOrders(start(),[{},{},{},{}],7,{aborted:true})).toBeNull()
  })
})
