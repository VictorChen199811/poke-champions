import { describe, it, expect } from 'vitest'
import { calcScenario } from '../damageScenario'

/**
 * Smogon 沒有實作或與遊戲不同、因此不在黃金樣本內的規則。
 */
const stats = (n) => ({ hp: n, atk: n, def: n, spa: n, spd: n, spe: n })
function sc({ move, attacker = {}, defender = {}, options = {}, field = {} }) {
  return {
    level: 50,
    doubles: false,
    attacker: { apiName: 'test-a', types: ['psychic'], stats: stats(150), rank: 0, ability: null, item: null, status: null, hpPct: 100, ...attacker },
    defender: { apiName: 'test-d', types: ['psychic'], stats: stats(150), rank: 0, atkRank: 0, ability: null, item: null, status: null, hpPct: 100, ...defender },
    move: { category: 'physical', ...move },
    options,
    field: { weather: null, terrain: null, helpingHand: false, screen: null, friendGuard: false, stealthRock: false, ...field },
  }
}
const normal = (slug, power, extra = {}) => ({ slug, type: 'normal', power, ...extra })

describe('calcScenario 特殊招式規則', () => {
  it('憤怒之拳：每被打一次威力 +50，最高 350', () => {
    const base = calcScenario(sc({ move: normal('rage-fist', 50), options: { rageFistHits: 0 } }))
    const two = calcScenario(sc({ move: normal('rage-fist', 50), options: { rageFistHits: 2 } }))
    const ref150 = calcScenario(sc({ move: normal('tackle', 150) }))
    const ref350 = calcScenario(sc({ move: normal('tackle', 350) }))
    expect(two.rolls).toEqual(ref150.rolls)
    expect(base.max).toBeLessThan(two.max)
    expect(calcScenario(sc({ move: normal('rage-fist', 50), options: { rageFistHits: 9 } })).rolls).toEqual(ref350.rolls)
  })

  it('掃墓（Last Respects）：雙打 3 隻同伴倒下時威力 200', () => {
    const r = calcScenario(sc({ move: normal('last-respects', 50), options: { lastRespectsFainted: 3 } }))
    expect(r.rolls).toEqual(calcScenario(sc({ move: normal('tackle', 200) })).rolls)
  })

  it('憤怒門牙：固定造成目前 HP 的一半', () => {
    const r = calcScenario(sc({ move: normal('super-fang', null), defender: { hpPct: 50 } }))
    expect(r.fixed).toBe(true)
    expect(r.min).toBe(Math.floor(r.curHp / 2))
    expect(r.max).toBe(r.min)
  })

  it('硬撐：灼傷時威力翻倍且不受灼傷減半', () => {
    const burned = calcScenario(sc({ move: normal('facade', 70), attacker: { status: 'burn' } }))
    expect(burned.rolls).toEqual(calcScenario(sc({ move: normal('tackle', 140) })).rolls)
  })

  it('雪崩等條件招式：條件成立時威力翻倍', () => {
    const off = calcScenario(sc({ move: { slug: 'avalanche', type: 'ice', power: 60 } }))
    const on = calcScenario(sc({ move: { slug: 'avalanche', type: 'ice', power: 60 }, options: { moveCondition: true } }))
    const ref = calcScenario(sc({ move: { slug: 'ice-punch', type: 'ice', power: 120 } }))
    expect(on.rolls).toEqual(ref.rolls)
    expect(off.max).toBeLessThan(on.max)
  })

  it('親子愛：半減果只在第一擊發動', () => {
    const r = calcScenario(sc({
      move: { slug: 'shadow-ball', type: 'ghost', power: 80, category: 'special' },
      attacker: { ability: 'parental-bond', types: ['normal'] },
      defender: { item: 'kasib-berry' },
    }))
    expect(r.nHits).toBe(2)
    expect(r.berryActivated).toBe(true)
    const noBerry = calcScenario(sc({
      move: { slug: 'shadow-ball', type: 'ghost', power: 80, category: 'special' },
      attacker: { ability: 'parental-bond', types: ['normal'] },
    }))
    expect(r.hitRolls[0][15]).toBeLessThan(noBerry.hitRolls[0][15])
    expect(r.hitRolls[1]).toEqual(noBerry.hitRolls[1])
  })

  it('多段招式：擊倒判定以總傷害計算', () => {
    const r = calcScenario(sc({ move: { slug: 'rock-blast', type: 'rock', power: 25 }, options: { hits: 5 } }))
    expect(r.nHits).toBe(5)
    expect(r.min).toBe(r.hitRolls.reduce((s, h) => s + h[0], 0))
    const single = calcScenario(sc({ move: { slug: 'rock-blast', type: 'rock', power: 25 }, options: { hits: 2 } }))
    expect(single.max).toBeLessThan(r.max)
  })

  it('目前 HP 低於最大值時，擊倒判定使用目前 HP', () => {
    const full = calcScenario(sc({ move: normal('tackle', 90) }))
    const half = calcScenario(sc({ move: normal('tackle', 90), defender: { hpPct: 30 } }))
    expect(half.curHp).toBeLessThan(full.curHp)
    expect(half.ko.hits).toBeLessThanOrEqual(full.ko.hits)
  })
})
