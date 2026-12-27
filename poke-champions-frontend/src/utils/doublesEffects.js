// Deterministic branches used by the multi-turn planner only.
import { slugOf } from './battleMatchup'

export const ailments = {
  'will-o-wisp':'burn', toxic:'toxic', 'poison-powder':'poison', 'poison-gas':'poison',
  'thunder-wave':'paralyze', glare:'paralyze', 'stun-spore':'paralyze', nuzzle:'paralyze',
  spore:'sleep', 'sleep-powder':'sleep', hypnosis:'sleep', 'lovely-kiss':'sleep', 'sing':'sleep',
}
export const statusMove = m => slugOf(m)!=='nuzzle' && !!ailments[slugOf(m)]
export const grounded = p => !p.box.types.includes('flying') && p.box.ability!=='levitate' && p.box.item!=='air-balloon'
const thaws = new Set(['flame-wheel','flare-blitz','scald','steam-eruption','sacred-fire','fusion-flare','burn-up','pyro-ball'])
const drain = new Set(['drain-punch','giga-drain','horn-leech','leech-life','bitter-blade','parabolic-charge','draining-kiss'])
const recoil = { 'double-edge':3, 'brave-bird':3, 'flare-blitz':3, 'volt-tackle':3, 'wood-hammer':3, 'wild-charge':4, 'head-smash':2 }

export function setStatus(unit,status) {
  unit.status = status || null
  unit.count = 0
}

export function canAct(s,i,move) {
  const unit = s.units[i]
  const status = unit.status
  if (status==='paralyze' && unit.stopped) return status
  if (status==='sleep' || status==='freeze') {
    unit.count++
    if (unit.count<3 && !(status==='freeze' && thaws.has(slugOf(move)))) return status
    setStatus(unit,null)
    s.events.push({ i,key:'cured' })
  }
  return null
}

function changeHp(s,i,key,amount) {
  if (!s.hp[i] || (amount < 0 && s.team[i].box.ability==='magic-guard')) return
  const before = s.hp[i]
  s.hp[i] = Math.max(0,Math.min(s.team[i].fighter.stats.hp,before+amount))
  if (before!==s.hp[i]) s.events.push({i,key,amount:s.hp[i]-before})
}

function immunity(s,j,status) {
  const p = s.team[j], a = p.box.ability, types = p.box.types
  const groundedNow = grounded({box:{ ...p.box,item:s.items[j] }})
  if (groundedNow && (s.field.terrain==='misty' || (s.field.terrain==='electric' && status==='sleep'))) return true
  if (a==='purifying-salt' || a==='comatose' || (a==='leaf-guard' && s.field.weather==='sun')) return true
  if (status==='burn') return types.includes('fire') || ['water-veil','water-bubble'].includes(a)
  if (status==='paralyze') return types.includes('electric') || a==='limber'
  if (status==='sleep') return ['insomnia','vital-spirit','sweet-veil'].includes(a)
  return types.includes('poison') || types.includes('steel') || a==='immunity'
}

export function applyAilment(s,i,j,key) {
  const status = ailments[key], unit = s.units[j]
  const { ability,types } = s.team[j].box
  if (!s.hp[j] || unit.status || immunity(s,j,status)) return false
  if (key!=='nuzzle' && (ability==='good-as-gold' ||
    (s.team[i].box.ability==='prankster' && types.includes('dark')))) return false
  if (key==='thunder-wave' && (types.includes('ground') || ['volt-absorb','motor-drive','lightning-rod'].includes(ability))) return false
  if (key==='will-o-wisp' && ability==='flash-fire') return false
  if (['spore','sleep-powder','poison-powder','stun-spore'].includes(key) &&
    (types.includes('grass') || ability==='overcoat' || s.items[j]==='safety-goggles')) return false
  setStatus(unit,status)
  if (s.items[j]==='lum-berry' || (status==='sleep' && s.items[j]==='chesto-berry')) {
    s.items[j] = null
    setStatus(unit,null)
    s.events.push({i:j,key:'cured'})
  }
  return true
}

export function afterHit(s,i,j,move) {
  if (!s.hp[j]) return
  const key = slugOf(move)
  if (key==='nuzzle') applyAilment(s,i,j,key)
  const type = move.type?.name || move.type
  if (s.units[j].status==='freeze' && (String(type).toLowerCase()==='fire' || ['scald','steam-eruption'].includes(key))) {
    setStatus(s.units[j],null)
    s.events.push({i:j,key:'cured'})
  }
  checkBerry(s,j)
}
function checkBerry(s,i) {
  const max = s.team[i].fighter.stats.hp
  if (s.hp[i] && s.hp[i]*2<=max && s.items[i]==='sitrus-berry') {
    changeHp(s,i,'berry',Math.max(1,Math.floor(max/4)))
    s.items[i] = null
  }
}

export function afterAttack(s,i,key,total) {
  if (!total || !s.hp[i]) return
  const ability = s.team[i].box.ability
  if (drain.has(key)) changeHp(s,i,'drain',Math.max(1,Math.round(total*(key==='draining-kiss'?0.75:0.5))))
  if (recoil[key] && ability!=='rock-head') changeHp(s,i,'recoil',-Math.max(1,Math.round(total/recoil[key])))
  if (s.items[i]==='life-orb') changeHp(s,i,'orb',-Math.max(1,Math.floor(s.team[i].fighter.stats.hp/10)))
  checkBerry(s,i)
}

export function settle(s) {
  // Finish one phase for all active combatants before starting the next.
  const each = fn => s.team.forEach((p,i) => {
    if (!s.hp[i]) return
    const part = divisor => Math.max(1,Math.floor(p.fighter.stats.hp/divisor))
    fn(i,part,p.box.ability,p.box.types)
    checkBerry(s,i)
  })
  each((i,part,a,types) => {
    if (s.field.weather==='sand' && !types.some(t=>['rock','ground','steel'].includes(t)) &&
      !['sand-force','sand-rush','sand-veil','overcoat'].includes(a) && s.items[i]!=='safety-goggles') changeHp(s,i,'sand',-part(16))
    if (s.field.weather==='rain' && a==='rain-dish') changeHp(s,i,'rain',part(16))
    if (s.field.weather==='snow' && a==='ice-body') changeHp(s,i,'snow',part(16))
  })
  each((i,part,a,types) => {
    if (s.field.terrain==='grassy' && grounded({box:{ability:a,types,item:s.items[i]}})) changeHp(s,i,'grass',part(16))
    if (s.items[i]==='leftovers') changeHp(s,i,'leftovers',part(16))
    if (s.items[i]==='black-sludge') changeHp(s,i,'sludge',types.includes('poison') ? part(16) : -part(8))
  })
  each((i,part,a) => {
    const unit = s.units[i], status = unit.status
    if (status==='burn') changeHp(s,i,'burn',-part(a==='heatproof'?32:16))
    if (status==='poison' || status==='toxic') {
      if (status==='toxic') unit.count = Math.min(15,unit.count+1)
      if (a==='poison-heal') changeHp(s,i,'poisonHeal',part(8))
      else changeHp(s,i,status,status==='poison' ? -part(8) : -unit.count*part(16))
    }
    if (s.hp[i] && !status && ['flame-orb','toxic-orb'].includes(s.items[i])) {
      const next = s.items[i]==='flame-orb' ? 'burn' : 'toxic'
      if (!immunity(s,i,next)) {
        setStatus(unit,next)
        s.events.push({i,key:next})
      }
    }
  })
}
