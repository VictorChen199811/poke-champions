import { boostHost, commanderSlots } from './commander'
import { combinations, intimidateRanks, legalLineup, slugOf, TERRAIN_SETTERS, WEATHER_SETTERS } from './battleMatchup'
import { bestAction, initial, isSupport, movesFor, resolveActions } from './doublesTurn'
import { setStatus, settle, statusMove } from './doublesEffects'

const seats = [0,1,2,3]
const side = i => i<2 ? 0 : 1
const rivals = i => i<2 ? [2,3] : [0,1]
const timed = ['wind','reflect','lightScreen','auroraVeil']
const zeroRanks = () => ({ physical:0,special:0 })
const fraction = u => u.hp/u.profile.fighter.stats.hp
export const roundMoves = p => [...movesFor(p),...p.member.moves.filter(statusMove)]

// A draft locks at most four per side. Never treat two inferred opposing items
// as proof that those opponents cannot be selected together.
export function reserveGroups(pool,leads,preferred=[],own=true) {
  const options = pool.map((p,i)=>i).filter(i=>pool[i] && !leads.includes(i))
  for (const count of [2,1]) {
    const valid = combinations(options,count).filter(group =>
      legalLineup([...leads,...group].map(i=>pool[i].fighter),own))
    if (!valid.length) continue
    const priority = ids => ids.reduce((n,i)=> n + Number(preferred.includes(i))*10 +
      Number(!!pool[i].fighter.moves.length),0)
    return valid.sort((a,b)=>priority(b)-priority(a))
  }
  return [[]]
}

export function startSequence(team,backs=[[],[]],rule='normal') {
  const unit = (profile,side) => ({
    profile,side,hp:profile.fighter.stats.hp,item:profile.box.item,status:null,count:0,
    ranks:zeroRanks(),turns:0,guarded:false,
  })
  const units = [...team.map((p,i)=>unit(p,side(i))),...backs.flatMap((group,k)=>group.map(p=>unit(p,k)))]
  units.forEach((u,id)=>{ u.id = id })
  const state = { units,turn:1,field:{weather:null,terrain:null},clock:{ weather:0,terrain:0,room:rule==='room'?5:0 },
    sides:[{wind:rule==='wind'?4:0},{}] }
  enter(state,seats)
  return state
}

function clone(state) {
  return { ...state,units:state.units.map(u=>({ ...u,ranks:{ ...u.ranks } })),
    sides:state.sides.map(s=>({ ...s })),clock:{ ...state.clock },field:{ ...state.field } }
}

function enter(state,positions) {
  const units = state.units
  for (const i of [...positions].sort((a,b)=>units[b].profile.fighter.speed-units[a].profile.fighter.speed)) {
    const ability = units[i].profile.box.ability
    for (const [key,table] of [['weather',WEATHER_SETTERS],['terrain',TERRAIN_SETTERS]]) {
      if (!table[ability]) continue
      state.field[key] = table[ability]
      state.clock[key] = 5
    }
    if (ability!=='intimidate') continue
    for (const j of rivals(i)) {
      if (!units[j].hp) continue
      const delta = intimidateRanks({...units[j].profile.fighter,item:units[j].item})
      for (const stat of ['physical','special']) {
        units[j].ranks[stat] = Math.max(-6,Math.min(6,units[j].ranks[stat]+delta[stat]))
      }
    }
  }
  // Apply the boost once on pairing, including a replacement or switch.
  for (const i of commanderSeats(state)) {
    const host = units[i^1]
    if (host.commanded) continue
    host.commanded = true
    boostHost(host.ranks)
  }
}

export function commanderSeats(state) {
  const active = state.units.slice(0,4)
  return commanderSlots(active.map(u=>u.profile),active.map(u=>u.hp))
}

export function reserves(state,i) {
  if (state.units[i].commanded || state.units[i^1].commanded) {
    const hidden = commanderSeats(state)
    if (hidden.has(i) || hidden.has(i^1)) return []
  }
  return state.units.flatMap((u,k)=>k>=4 && u.side===side(i) && u.hp ? [k] : [])
}
export function remaining(state) {
  return [0,1].map(k=>state.units.filter(u=>u.side===k && u.hp).length)
}

function exchange(state,swaps,forced) {
  const events = []
  for (const i of seats) {
    const k = swaps[i]
    if (k==null) continue
    const outgoing = state.units[i], incoming = state.units[k]
    if (!reserves(state,i).includes(k) || !!outgoing.hp===forced || events.some(e=>e.k===k)) {
      throw new RangeError('Invalid reserve')
    }
    if (outgoing.hp && outgoing.profile.box.ability==='regenerator') {
      const max = outgoing.profile.fighter.stats.hp
      outgoing.hp = Math.min(max,outgoing.hp+Math.floor(max/3))
    }
    if (outgoing.profile.box.ability==='natural-cure') setStatus(outgoing,null)
    if (outgoing.status==='toxic') outgoing.count = 0
    Object.assign(outgoing,{commanded:false,ranks:zeroRanks(),turns:0,guarded:false})
    state.units[i] = incoming
    state.units[k] = outgoing
    events.push({i,k,from:outgoing.profile,to:incoming.profile,forced})
  }
  enter(state,events.map(e=>e.i))
  return events
}

// Replacements enter between turns and may act. A tactical switch consumes
// the outgoing action and must not let the incoming Pokémon move this turn.
export function prepareRound(prior,choices={},conditions={}) {
  const state = clone(prior)
  const forced = {}
  for (const i of seats) {
    if (state.units[i].hp) continue
    const available = reserves(state,i).filter(k=>!Object.values(forced).includes(k))
    if (available.length) forced[i] = available.includes(choices[i]) ? choices[i] : available[0]
  }
  const entries = exchange(state,forced,true)
  for (const i of seats) {
    const unit = state.units[i], condition = conditions[i]
    if (!unit.hp || !condition) continue
    if (condition.status!==unit.status) setStatus(unit,condition.status)
    unit.stopped = !!condition.stopped
  }
  return {state,entries}
}

function workingState(state) {
  const units = state.units.slice(0,4)
  const s = initial(units.map(u=>u.profile),'normal')
  const hp = units.map(u=>u.hp)
  const faintedBack = [0,1].map(k => state.units.slice(4).filter(u => u.side===k && !u.hp).length)
  return { ...s,units,events:[],hp,hidden:commanderSeats(state),faintedBack,startHp:[...hp],items:units.map(u=>u.item),ranks:units.map(u=>u.ranks),
    field:state.field,sides:state.sides,room:state.clock.room }
}

export function recommendOrders(state) {
  const s = workingState(state)
  return seats.map(i=>{
    const enemies = rivals(i).filter(j=>s.hp[j] && !s.hidden.has(j))
    if (!s.hp[i] || s.hidden.has(i) || !enemies.length) return {}
    const order = bestAction(s,i,enemies)
    const u = s.units[i]
    const usable = m => !(u.turns && ['fake-out','first-impression'].includes(slugOf(m)))
    const coverage = roundMoves(u.profile).find(m=>statusMove(m) && enemies.some(j=>!s.units[j].status))
    if (order.move && usable(order.move) && !isSupport(order.move)) return order
    if (coverage) return {move:coverage,target:enemies.find(j=>!s.units[j].status)}
    return {move:roundMoves(u.profile).find(usable),target:enemies[0]}
  })
}

export function forecast(state,orders,roll=7) {
  const next = clone(state)
  const swaps = exchange(next,orders.map(o=>o?.swap),false)
  const switched = new Set(swaps.map(e=>e.i))
  const s = workingState(next)
  const before = s.hp.slice()
  const result = resolveActions(s,orders,roll,switched)
  const actions = s.events.splice(0)
  settle(s)
  for (const i of seats) {
    const u = next.units[i]
    u.hp = s.hp[i]
    u.item = s.items[i]
    u.guarded = s.blocked.has(i)
    u.stopped = false
    u.turns++
  }
  const expired = []
  next.sides = s.sides.map((team,k)=>{
    const side = {}
    for (const name of timed) {
      if (!team[name]) continue
      if (team[name]===1) expired.push({name,k})
      else side[name] = team[name]-1
    }
    return side
  })
  next.clock.room = s.room
  for (const name of ['weather','terrain','room']) {
    if (!next.clock[name] || --next.clock[name]) continue
    expired.push({name:next.field[name] || name})
    if (name!=='room') next.field[name] = null
  }
  next.turn++
  const alive = remaining(next)
  return {next,swaps,before,log:result.log,speeds:result.speeds,actions,end:s.events,expired,alive,finished:alive.includes(0)}
}

// Replay one change at a time with identical enemy orders, roll and field.
// Preserve both reserves in the score, including HP saved by retreating.
export function compareSwitches(state,orders,roll,baseline) {
  const score = frame => frame.units.reduce((n,u)=>n+(u.side?-1:1)*((u.hp?2:0)+fraction(u)),0)
  const base = score(baseline.next)
  const choices = []
  for (const i of [0,1]) {
    if (!state.units[i].hp || orders[i]?.swap!=null) continue
    for (const k of reserves(state,i)) {
      if (orders[1-i]?.swap===k) continue
      const plan = orders.slice()
      plan[i] = {swap:k}
      const trial = forecast(state,plan,roll)
      choices.push({i,k,improvement:score(trial.next)-base,stay:baseline.next.units[i].hp,
        incoming:trial.next.units[i].hp,alive:trial.alive})
    }
  }
  return choices.sort((a,b)=>b.improvement-a.improvement)
}

// Compare the reserve groups with the same opening and opponent, without
// changing the interactive timeline. Later turns use the live auto policy.
export function projectReserves(team,pool,groups,opposing,rule,opening,conditions,roll) {
  return groups.map((ids,index)=>{
    let frame = startSequence(team,[ids.map(i=>pool[i]),opposing],rule)
    if (frame.units.some(u=>!roundMoves(u.profile).length)) return {index,score:null}
    const turn = threeTurns(frame, roll, opening, conditions)
    frame = turn.next
    const hp = [0,1].map(k=>{
      const party = frame.units.filter(u=>u.side===k)
      return Math.round(100*party.reduce((sum,u)=>sum+fraction(u),0)/party.length)
    })
    const alive = turn.alive
    return {index,alive,hp,score:200*(alive[0]-alive[1])+hp[0]-hp[1]}
  }).sort((a,b)=>(b.score ?? -Infinity)-(a.score ?? -Infinity))
}

export function threeTurns(frame, roll = 7, opening, conditions = {}) {
  let turn
  for (let n = 0; n < 3; n++) {
    const { state } = prepareRound(frame, {}, n ? {} : conditions)
    turn = forecast(state, !n && opening ? opening : recommendOrders(state), roll)
    if (turn.finished) break
    frame = turn.next
  }
  return turn
}
