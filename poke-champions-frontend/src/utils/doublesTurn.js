import { boostHost, commanderSlots } from './commander'
import { afterAttack, afterHit, ailments, applyAilment, canAct, grounded, statusMove } from './doublesEffects'
import { combinations, duelField, FAKE_OUT_IMMUNE, HITS_ALLY, intimidateRanks, legalLineup, slugOf } from './battleMatchup'
import { rollsFor, speedFor } from './duelAnalysis'
import { calcScenario } from './damageScenario'
import { moveFlagsOf } from '../data/moveFlags'

// Seats 0/1 are allied, 2/3 opposing. Profiles remain immutable across simulations.
const side = i => i < 2 ? 0 : 1
const rivals = i => i < 2 ? [2,3] : [0,1]
const mate = i => i ^ 1
const guards = new Set(['protect','detect','spiky-shield','kings-shield','baneful-bunker','silk-trap','burning-bulwark'])
const screens = { reflect:'reflect','light-screen':'lightScreen','aurora-veil':'auroraVeil' }
const supports = new Set([...guards,...Object.keys(screens),'tailwind','trick-room','helping-hand',
  'follow-me','rage-powder','wide-guard','quick-guard'])
const priorities = { 'helping-hand':5,'wide-guard':3,'quick-guard':3,'fake-out':3,
  'follow-me':2,'rage-powder':2,'extreme-speed':2,'first-impression':2,'feint':2,
  'trick-room':-7,roar:-6,'dragon-tail':-6,'circle-throw':-6,'focus-punch':-3,
  'shell-trap':-3,'beak-blast':-3,'avalanche':-4,'reversal':0 }
const priorityBlockers = new Set(['queenly-majesty','armor-tail','dazzling'])
const recoilKO = new Set(['explosion','self-destruct','misty-explosion','final-gambit'])
export const isSupport = move => supports.has(slugOf(move))
export const movesFor = p => p.member.moves.filter(m => isSupport(m) || p.fighter.moves.includes(m))
export function spreadMove(move, profile, terrain) {
  const key = slugOf(move)
  return key==='poison-gas' || moveFlagsOf(key).includes('p') || HITS_ALLY.has(key) ||
    (key === 'expanding-force' && terrain === 'psychic' && grounded(profile))
}
export function priority(p,move,field,full) {
  const key = slugOf(move)
  if (!key) return -10
  const base = guards.has(key) ? 4 : priorities[key] ?? (moveFlagsOf(key).includes('q') ? 1 : 0)
  if (key === 'grassy-glide' && field.terrain === 'grassy' && grounded(p)) return 1
  if (p.box.ability === 'prankster' && (isSupport(move) || statusMove(move))) return base + 1
  if (full && p.box.ability === 'gale-wings' && (move.type?.name || move.type)?.toLowerCase() === 'flying') return base + 1
  return base
}
export function initial(team, rule) {
  const field = duelField(...team.map(p => p.fighter))
  const ranks = team.map((p,i) => {
    const n = rivals(i).filter(j => team[j].box.ability === 'intimidate').length
    const r = intimidateRanks(p.fighter)
    return { physical:n*r.physical,special:n*r.special }
  })
  const hp = team.map(p => p.fighter.stats.hp)
  const hidden = commanderSlots(team,hp)
  for (const i of hidden) boostHost(ranks[mate(i)])
  return {
    team, field, ranks, startHp:[...hp], hp, hidden, items:team.map(p => p.box.item),
    sides:[{wind:rule === 'wind'},{}], room:rule === 'room',
    helped:new Set(), blocked:new Set(), flinched:new Set(), acted:new Set(),
  }
}
function speed(s,i) {
  const p = s.team[i]
  const current = s.items[i] === p.box.item ? p : { ...p,box:{ ...p.box,item:s.items[i] } }
  const value = speedFor(current,s.field,s.sides[side(i)].wind,s.ranks[i].speed)
  const status = s.units?.[i].status
  if (status && p.box.ability==='quick-feet') return Math.floor(value*1.5)
  return status==='paralyze' ? Math.max(1,Math.floor(value/2)) : value
}
function liveProfile(s,i) {
  const p = s.team[i]
  const max = p.fighter.stats.hp
  // The calculator floors HP from a percentage. Use an interior point.
  const hpPct = s.hp[i] === max ? 100 : (s.hp[i]+0.1)*100/max
  const status = s.units?.[i].status ?? p.box.status
  const alliesFainted = (s.faintedBack?.[side(i)] ?? 0) + Number(!s.hp[mate(i)])
  return { ...p, box:{ ...p.box,hpPct,alliesFainted,item:s.items[i],status:status==='toxic' ? 'poison' : status } }
}
function nextAction(s,orders,pending) {
  const list = pending.map(i => ({ i, speed:speed(s,i), priority:priority(s.team[i],orders[i]?.move,s.field,s.hp[i]===s.team[i].fighter.stats.hp) }))
    .sort((a,b) => b.priority-a.priority || (s.room ? a.speed-b.speed : b.speed-a.speed) || a.i-b.i)
  const next = list[0]
  next.tie = next.speed === list[1]?.speed && next.priority === list[1]?.priority
  return next
}
// In Champions a hidden ally is not a spread target. Single-target
// attacks aimed at it hit the host instead, until the host faints.
const hidden = (s,i) => s.hidden.has(i) && s.hp[mate(i)] > 0
function liveTargets(s,i,move) {
  const both = rivals(i)
  if (HITS_ALLY.has(slugOf(move))) both.push(mate(i))
  return both.filter(j => s.hp[j] > 0 && !hidden(s,j))
}
function hitFor(s,i,j,move,multiple) {
  const ally = mate(j)
  const k = slugOf(move)
  const shield = s.sides[side(j)]
  const physical = String(move.category).toUpperCase() === 'PHYSICAL'
  const screen = shield.auroraVeil ? 'auroraVeil' : physical && shield.reflect ? 'reflect' :
    !physical && shield.lightScreen ? 'lightScreen' : null
  const field = { ...s.field,format:'doubles',sides:{
    attacker:{ helpingHand:s.helped.has(i) },
    defender:{ screen,friendGuard:s.hp[ally]>0 && s.team[ally].box.ability==='friend-guard' },
  } }
  const condition = k==='assurance' ? s.hp[j]<s.startHp[j] :
    k==='payback' ? s.acted.has(j) : ['fishious-rend','bolt-beak'].includes(k) ? !s.acted.has(j) :
    k==='avalanche' && s.hp[i]<s.startHp[i]
  return rollsFor(liveProfile(s,i),liveProfile(s,j),move,field,speed(s,i),speed(s,j),
    { ranks:s.ranks[i],defensiveRanks:s.ranks[j],multiple,condition })
}
function spend(s,j,hit,damage) {
  if (!damage) return
  const item = s.items[j]
  if (hit.result.berryActivated || item==='air-balloon' || slugOf(hit.move)==='knock-off' ||
    (item==='focus-sash' && damage>=s.hp[j] && hit.endure)) s.items[j] = null
  s.hp[j] = Math.max(hit.endure ? 1 : 0,s.hp[j]-damage)
}
function support(s,i,key) {
  const own = s.sides[side(i)]
  if (guards.has(key)) {
    if (s.units?.[i].guarded) return false
    s.blocked.add(i)
  }
  else if (key==='helping-hand') {
    if (!s.hp[mate(i)] || s.acted.has(mate(i))) return false
    s.helped.add(mate(i))
  } else if (key==='trick-room') s.room = s.room ? 0 : 5
  else if (key==='tailwind') own.wind ||= 4
  else if (key==='follow-me' || key==='rage-powder') own.redirect = { i,key }
  else if (key==='aurora-veil' && s.field.weather!=='snow') return false
  else if (screens[key]) own[screens[key]] ||= s.items[i]==='light-clay' ? 8 : 5
  else own[key] = true
  return true
}
function redirect(s,i,j) {
  const redirector = s.sides[side(j)].redirect
  if (!redirector || !s.hp[redirector.i]) return j
  const p = s.team[i].box
  if (['stalwart','propeller-tail'].includes(p.ability)) return j
  if (redirector.key==='rage-powder' &&
      (p.types.includes('grass') || p.ability==='overcoat' || s.items[i]==='safety-goggles')) return j
  return redirector.i
}
function blockReason(s,i,j,action,spread,key) {
  if (key==='feint') s.blocked.delete(j)
  if (s.blocked.has(j) && !(s.team[i].box.ability==='unseen-fist' && moveFlagsOf(key).includes('c'))) return 'guard'
  const shield = s.sides[side(j)]
  if (spread && shield['wide-guard']) return 'guard'
  if (action.priority>0 && side(i)!==side(j)) {
    if (shield['quick-guard'] || (s.field.terrain==='psychic' && grounded(liveProfile(s,j)))) return 'priority'
    if (s.team[i].box.ability!=='mold-breaker' &&
        [j,mate(j)].some(x => s.hp[x] && priorityBlockers.has(s.team[x].box.ability))) return 'priority'
  }
  if (i===mate(j) && s.team[j].box.ability==='telepathy') return 'immune'
  return null
}

// Isolate a support effect at this roll, keeping every other condition fixed.
// These deltas describe raw damage, even when the defender has little HP left.
export function supportDeltas(hit,roll) {
  if (!hit || hit.result.immune) return []
  const { scenario:sc } = hit
  return ['helpingHand','friendGuard','screen'].flatMap(key => {
    if (!sc.field[key]) return []
    const field = { ...sc.field,[key]:null }
    const plain = calcScenario({ ...sc,field },{firstTurnOnly:true})
    const amount = hit.result.rolls[roll] - plain.rolls[roll]
    return amount ? [{ key,amount }] : []
  })
}

// A deterministic turn for the chosen roll. Re-evaluate order after speed control
// and apply damage to all spread targets from the same pre-attack field.
export function simulateTurn(team,orders,rule='normal',roll=7) {
  return resolveActions(initial(team,rule),orders,roll)
}

// Both the quick preview and the multi-turn planner run the same action queue.
// The latter provides a fresh mutable working copy and seats that spent a turn switching.
export function resolveActions(s,orders,roll,switched = new Set()) {
  const team = s.team
  const speeds = team.map((_,i) => speed(s,i))
  const pending = [0,1,2,3].filter(i => !switched.has(i) && s.hp[i] && !hidden(s,i)), log = []
  while (pending.length) {
    const action = nextAction(s,orders,pending)
    const { i } = action
    pending.splice(pending.indexOf(i),1)
    const { move,target } = orders[i] || {}
    const key = slugOf(move)
    const row = { ...action,move,hits:[] }
    log.push(row)
    if (!s.hp[i]) { row.reason='fainted'; continue }
    if (!rivals(i).some(j => s.hp[j])) { row.reason='noTarget'; continue }
    if (s.units) {
      const stopped = canAct(s,i,move)
      if (stopped) { row.reason=stopped; continue }
      if (s.units[i].turns && ['fake-out','first-impression'].includes(key)) { row.reason='failed'; continue }
    }
    if (s.flinched.has(i)) { row.reason='flinch'; continue }
    if (!move) { row.reason='missing'; continue }
    s.acted.add(i)
    if (isSupport(move)) {
      row.reason = support(s,i,key) ? 'support' : 'failed'
      continue
    }
    const spread = spreadMove(move,liveProfile(s,i),s.field.terrain)
    const original = s.hp[target] && !hidden(s,target) ? target : mate(target)
    const list = spread ? liveTargets(s,i,move) : [redirect(s,i,original)].filter(j => s.hp[j])
    if (!list.some(j => side(j)!==side(i))) { row.reason='noTarget'; continue }
    for (const j of list) {
      const reason = blockReason(s,i,j,action,spread,key)
      if (s.units && statusMove(move)) {
        const success = !reason && applyAilment(s,i,j,key)
        row.hits.push({j, damage:0, reason:success ? ailments[key] : reason || 'failed',redirected:j!==target})
        continue
      }
      const hit = reason ? null : hitFor(s,i,j,move,list.length>1)
      const damage = hit?.result.rolls[roll] || 0
      row.hits.push({ j, hit, damage, reason:reason || (!hit ? 'failed' : hit.result.immune ? 'immune' : ''),
        redirected:!spread && j!==target })
    }
    for (const h of row.hits) {
      const { j, hit, damage } = h
      if (!hit) continue
      const before = s.hp[j]
      spend(s,j,hit,damage)
      h.damage = before-s.hp[j]
      h.ko = !s.hp[j]
      if (s.units && h.damage) afterHit(s,i,j,move)
      if (key==='fake-out' && damage && !FAKE_OUT_IMMUNE.has(team[j].box.ability) && s.items[j]!=='covert-cloak') s.flinched.add(j)
    }
    if (key==='order-up' && hidden(s,mate(i)) && row.hits.some(h => h.damage)) {
      const form = team[mate(i)].fighter.pokemon.apiName
      const stat = form.endsWith('-droopy') ? 'defense' : form.endsWith('-stretchy') ? 'speed' : 'physical'
      s.ranks[i][stat] = Math.min(6,s.ranks[i][stat]+1)
    }
    if (recoilKO.has(key)) s.hp[i] = 0
    if (s.units) afterAttack(s,i,key,row.hits.reduce((n,h)=>n+h.damage,0))
  }
  return { log, hp:s.hp,speeds, field:s.field, room:!!s.room, wind:s.sides.map(x => !!x.wind) }
}

// Independent damage rolls per strike (not just adding the two displayed
// endpoints). Coalesce equal remaining HP before evaluating the second move.
function distribution(hit,hp) {
  if (!hit?.result.hitRolls) return new Map([[0,1]])
  let dist = new Map([[0,1]])
  for (const rolls of hit.result.hitRolls) {
    const next = new Map()
    for (const [sum,p] of dist) for (const damage of rolls) {
      const key = Math.min(hp-Number(hit.endure),sum+damage)
      next.set(key,(next.get(key)||0)+p/rolls.length)
    }
    dist = next
  }
  return dist
}
export function focusDamage(team,orders,rule,target) {
  const s = initial(team,rule)
  if (hidden(s,0) || hidden(s,1)) return null
  if (hidden(s,target)) return null
  const aimed = [0,1].every(i => {
    const m = orders[i]?.move
    return m && !isSupport(m) && (orders[i].target===target || spreadMove(m,team[i],s.field.terrain))
  })
  if (!aimed) return null
  const first = nextAction(s,orders,[0,1]).i
  const second = mate(first)
  const hp = s.hp[target], item = s.items[target]
  const hit = i => hitFor(s,i,target,orders[i].move,liveTargets(s,i,orders[i].move).length>1)
  const opener = hit(first)
  s.acted.add(first)
  let min = hp, max = 0, chance = 0
  const cache = new Map()
  const variable = ['hard-press','super-fang','endeavor'].includes(slugOf(orders[second].move))
  // Keep the first attack's raw lethal rolls separate from a natural 1 HP
  // survival, because only lethal rolls consume a Focus Sash.
  for (const [raw,p] of distribution(opener && { ...opener,endure:false },hp)) {
    s.hp[target] = hp
    s.items[target] = item
    spend(s,target,opener,raw)
    const amount = hp-s.hp[target]
    const key = (variable ? amount : amount>0)+':'+s.items[target]
    if (amount<hp && !cache.has(key)) cache.set(key,hit(second))
    const follow = amount<hp ? cache.get(key) : null
    // For HP-independent moves recalculate the cap for each remaining HP.
    for (const [extra,q] of distribution(follow,hp-amount)) {
      const sum = amount+extra
      min = Math.min(min,sum)
      max = Math.max(max,sum)
      if (sum>=hp) chance += p*q
    }
  }
  return { target,first,hp,min,max,chance:Math.min(1,chance) }
}

export function bestAction(s,i,targets) {
  if (hidden(s,i)) return {}
  targets = [...new Set(targets.map(j => hidden(s,j) ? mate(j) : j))]
  let best = null
  for (const move of s.team[i].fighter.moves) for (const target of targets) {
    if (s.units?.[i].turns && ['fake-out','first-impression'].includes(slugOf(move))) continue
    const hit = hitFor(s,i,target,move,liveTargets(s,i,move).length>1)
    if (!hit) continue
    const score = hit.chance + Math.min(1,hit.result.min/hit.result.curHp) +
      (slugOf(move)==='fake-out' && hit.result.min ? 0.3 : 0)
    if (!best || score>best.score) best = { move,target,score }
  }
  return best || { move:movesFor(s.team[i])[0],target:targets[0] }
}

export function autoOrders(team,rule,target) {
  const state = initial(team,rule)
  return team.map((_,i) => bestAction(state,i,i<2 && target!=null ? [target] : rivals(i)))
}
export function legalPairs(profiles, enforceItems=true) {
  const ids = profiles.map((_,i) => i).filter(i => profiles[i])
  return combinations(ids,2).filter(pair => legalLineup(pair.map(i => profiles[i].fighter),enforceItems))
}

function valueOf(team,result) {
  // Net knockouts first, then remaining HP and control carried into next turn.
  const value = (hp,i) => (hp>0 ? 2 : 0)+hp/team[i].fighter.stats.hp
  const power = result.hp.reduce((sum,hp,i) => sum+(i<2 ? 1 : -1)*value(hp,i),0)
  return power + 0.15*(Number(result.wind[0])-Number(result.wind[1]))
}

// Score alternatives against the same opponent policy. Avoid treating an
// empty or unsupported enemy moveset as a free win.
export function rankLeads(own,foes,rule='normal') {
  if (foes.length!==2 || foes.some(p => !p)) return []
  return legalPairs(own).map(ids => {
    const team = [...ids.map(i => own[i]),...foes]
    const state = initial(team,rule)
    const auto = autoOrders(team,rule)
    const candidates = [auto]
    for (const j of [2,3]) {
      const pair = [0,1].map(i => bestAction(state,i,[j]))
      candidates.push([...pair,...auto.slice(2)])
      for (const i of [0,1]) for (const move of movesFor(team[i])) {
        if (hidden(state,i) || (!isSupport(move) && slugOf(move)!=='fake-out')) continue
        const orders = [...pair,...auto.slice(2)]
        orders[i] = { move,target:j }
        candidates.push(orders)
      }
    }
    const known = auto.every((a,i) => a.move || hidden(state,i)) && team.slice(0,2).some(p=>p.fighter.moves.length) && team.slice(2).every(p => p.fighter.moves.length)
    const seen = new Set()
    let best
    for (const orders of candidates) {
      const key = orders.slice(0,2).map(o => slugOf(o.move)+':'+o.target).join('/')
      if (seen.has(key)) continue
      seen.add(key)
      const result = simulateTurn(team,orders,rule)
      const score = known ? valueOf(team,result) : null
      if (!best || score>best.score) best = { ids,team,orders,score,result }
    }
    return best
  }).sort((a,b) => (b.score ?? -Infinity)-(a.score ?? -Infinity))
}
