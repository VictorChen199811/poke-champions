import { slugOf } from './battleMatchup'
import { forecast, reserves, roundMoves } from './doublesBattle'
import { isSupport, spreadMove } from './doublesTurn'

// Count the entire selected party, including a damaged member that switched out.
export function outcome(result) {
  const hp=[0,1].map(side=>{
    const party=result.next.units.filter(u=>u.side===side)
    return Math.round(100*party.reduce((n,u)=>n+u.hp/u.profile.fighter.stats.hp,0)/party.length)
  })
  const [ours,theirs]=result.alive
  const terminal=result.finished ? Math.sign(ours-theirs)*2000 : 0
  return {hp,alive:result.alive,score:terminal+201*(ours-theirs)+hp[0]-hp[1]}
}

function options(state,i) {
  const u=state.units[i]
  if (!u.hp) return [{}]
  const list=[]
  for (const move of roundMoves(u.profile)) {
    if (u.turns && ['fake-out','first-impression'].includes(slugOf(move))) continue
    if (isSupport(move) || spreadMove(move,u.profile,state.field.terrain)) list.push({move,target:state.units[2].hp?2:3})
    else for (const target of [2,3]) if (state.units[target].hp) list.push({move,target})
  }
  if (!list.length) list.push({})
  return [...list,...reserves(state,i).map(swap=>({swap}))]
}

function key(state,orders) {
  return orders.slice(0,2).map(({swap,move,target},i)=>{
    if (swap!=null) return 'swap'+swap
    if (!move) return '-'
    const single=!isSupport(move) && !spreadMove(move,state.units[i].profile,state.field.terrain)
    return slugOf(move)+(single?'/'+target:'')
  }).join('|')
}

function evaluate(state,plan,roll,current) {
  const samples=[0,7,15].map(r=>{
    const result=forecast(state,plan,r)
    const fallen=result.next.units.filter(u=>!u.hp && state.units.some(prev=>prev.id===u.id && prev.hp))
    return {...outcome(result),fallen}
  })
  const scores=samples.map(s=>s.score)
  return {plan,current,samples,sample:samples[[0,7,15].indexOf(roll)] || samples[1],
    worst:Math.min(...scores),sum:scores.reduce((a,b)=>a+b,0),
    minAlive:Math.min(...samples.map(s=>s.alive[0])),maxFoes:Math.max(...samples.map(s=>s.alive[1]))}
}

// Counterfactuals hold the opponent fixed. The 3 paired rolls are scenarios,
// not a probability distribution. Yield between batches on smaller devices.
export async function rankOrders(state,orders,roll,signal) {
  const original=key(state,orders)
  const baseline=evaluate(state,orders,roll,true)
  const ranked=[baseline]
  const seen=new Set([original])
  const second=options(state,1)
  for (const a of options(state,0)) {
    for (const b of second) {
      if (a.swap!=null && a.swap===b.swap) continue
      const plan=[a,b,orders[2],orders[3]]
      const id=key(state,plan)
      if (seen.has(id)) continue
      seen.add(id)
      if (ranked.length%8===0) await new Promise(resolve=>setTimeout(resolve,0))
      if (signal?.aborted) return null
      ranked.push(evaluate(state,plan,roll,false))
    }
  }
  ranked.sort((a,b)=>b.worst-a.worst || b.sum-a.sum)
  return {baseline,count:ranked.length,best:ranked.slice(0,3)}
}
