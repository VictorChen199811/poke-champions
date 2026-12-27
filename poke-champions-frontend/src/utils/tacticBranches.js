import { battleProfile } from './checkupBattle'
import { slugOf } from './battleMatchup'
import { moveTypeName } from './damageInputs'
import { forecast, prepareRound, roundMoves, startSequence } from './doublesBattle'
import { captureReplay, captureTurn, validReplay } from './tacticReplay'

const stats = ['hp','attack','defense','specialAttack','specialDefense','speed']
const name = s => typeof s==='string' ? s.slice(0,120) : ''
const slots = [0,1,2,3]
const assert = ok => { if (!ok) throw new Error('incompatible') }

// Retain only calculator inputs, never the original team, account, or notes.
function packBuild({box,nature,member,source}) {
  return {
    base:stats.map(k=>Number(box.pokemon[k])),points:stats.map(k=>box.statPoints[k]),
    types:[...box.types],ability:box.ability || '',item:box.item || '',nature,source,
    moves:member.moves.map(m=>({
      name:slugOf(m) || '',displayName:name(m.displayName || m.name || m.apiName),chineseName:name(m.chineseName),
      japaneseName:name(m.japaneseName),suggested:!!m.suggested,type:moveTypeName(m),
      category:String(m.category || 'PHYSICAL').toUpperCase(),power:Math.max(0,Number(m.power) || 0),
    })),
  }
}

function unpackBuild(p,b) {
  const values = a => Object.fromEntries(stats.map((k,i)=>[k,a[i]]))
  const profile=battleProfile({
    pokemon:{...p,...values(b.base),types:b.types},statPoints:values(b.points),
    ability:b.ability,heldItem:b.item,nature:b.nature,source:b.source,moves:b.moves,
  })
  assert(profile && profile.fighter.stats.hp===p.hp)
  return profile
}

// Entries are immutable. Branches share the prefix and retain separate editable tails.
export function turnEntry(prior,prepared,orders,roll,result) {
  const {state,entries}=prepared
  const choices=Object.fromEntries(entries.map(e=>[e.i,e.k]))
  const conditions=state.units.slice(0,4).map(u=>({status:u.status || null,stopped:!!u.stopped}))
  return {choices,conditions,edits:orders,roll,result,state,trace:captureTurn(prior,result,roll,state)}
}

function packStep({choices,conditions,edits,roll}) {
  return {roll,seats:slots.map(i=>{
    const order=edits[i] || {}
    return [choices[i] ?? -1,conditions[i].status || '',conditions[i].stopped,
      order.swap ?? -1,slugOf(order.move) || '',order.target ?? -1]
  })}
}

export function saveWorkshop(fresh,rule,series,other,fork,line) {
  const replay=captureReplay(fresh,series.map(h=>h.trace))
  replay.lab={
    v:1,rule:rule || 'normal',builds:fresh.units.map(u=>packBuild(u.profile)),
    steps:series.map(packStep),fork:other?fork:-1,line:other?line:0,
    other:other?other.slice(fork).map(packStep):[],
  }
  return replay
}

function replayStep(prior,step) {
  const choices={},conditions={}
  step.seats.forEach(([k,status,stopped],i)=>{
    if (k>=0) choices[i]=k
    conditions[i]={status:status || null,stopped}
  })
  const prepared=prepareRound(prior,choices,conditions)
  const orders=step.seats.map(([,,,swap,key,target],i)=>{
    if (swap>=0) return {swap}
    const move=key && roundMoves(prepared.state.units[i].profile).find(m=>slugOf(m)===key)
    assert(!key || move)
    return {move:move || undefined,target:target<0?undefined:target}
  })
  const result=forecast(prepared.state,orders,step.roll)
  return turnEntry(prior,prepared,orders,step.roll,result)
}

function same(a,b) {
  if (a===b) return true
  if (!a || !b || typeof a!=='object' || typeof b!=='object') return false
  return Object.keys(a).length===Object.keys(b).length && Object.keys(a).every(k=>same(a[k],b[k]))
}

// Old traces remain playable. Never invent builds or silently replace a frozen outcome.
export function openWorkshop(trace,at) {
  const lab=trace.lab
  assert(validReplay(trace) && lab?.v===1 && lab.steps.length===trace.turns.length &&
    lab.builds.length===trace.roster.length && Array.isArray(lab.other))
  const units=trace.roster.map((p,i)=>unpackBuild(p,lab.builds[i]))
  const team=units.slice(0,4)
  const backs=[0,1].map(k=>units.slice(4).filter((_,i)=>trace.roster[i+4].side===k))
  const fresh=startSequence(team,backs,lab.rule)
  function run(prefix,steps,check) {
    assert(prefix.length+steps.length<=200)
    const series=prefix.slice()
    for (const step of steps) {
      const last=series.at(-1)?.result
      assert(!last?.finished && step.seats.length===4)
      const frame=replayStep(last?.next || fresh,step)
      if (check) assert(same(trace.turns[series.length],frame.trace))
      series.push(frame)
    }
    return series
  }
  const original=run([],lab.steps,true)
  if (at!=null) {
    assert(Number.isInteger(at) && original[at])
    return {team,backs,rule:lab.rule,series:original.slice(0,at+1),other:original,fork:at,line:1}
  }
  assert(lab.fork>=0 && lab.fork<original.length && lab.other.length && [0,1].includes(lab.line))
  const other=run(original.slice(0,lab.fork),lab.other,false)
  return {team,backs,rule:lab.rule,series:original,other,fork:lab.fork,line:lab.line}
}

export function speedQuery(frame) {
  const {state,result}=frame
  const slots=result.next.units.slice(0,4).map((u,i)=>({i,api:u.profile.box.pokemon.apiName})).filter(x=>result.before[x.i])
  return {
    ally:slots.filter(x=>x.i<2).map(x=>x.api).join(','),foes:slots.filter(x=>x.i>=2).map(x=>x.api).join(','),
    opening:slots.map(x=>result.speeds[x.i]).join(','),turn:state.turn,
    rule:state.clock.room?'room':state.sides[0].wind?'wind':'normal',
  }
}
