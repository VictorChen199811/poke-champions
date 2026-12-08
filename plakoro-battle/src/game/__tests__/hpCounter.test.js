import { describe, expect, it } from 'vitest'
import { createHpState, parseHpState, applyHp, setPokemon, resetHp, undoHp, DEFAULT_HP, MAX_HISTORY } from '../hpCounter.js'

describe('HP 計數', () => {
  it('一開始雙方都是預設上限', () => {
    const s = createHpState()
    expect(s.sides.map((x) => x.hp)).toEqual([DEFAULT_HP, DEFAULT_HP])
    expect(s.history).toEqual([])
  })

  it('扣血不會低於 0，回復不會超過上限，不改原本的物件', () => {
    const s0 = createHpState()
    const s1 = applyHp(s0, 0, -150)
    expect(s1.sides[0].hp).toBe(0)
    expect(s0.sides[0].hp).toBe(DEFAULT_HP)
    expect(applyHp(applyHp(s0, 1, -20), 1, 50).sides[1].hp).toBe(DEFAULT_HP)
  })

  it('沒有變化不留紀錄', () => {
    const s = createHpState()
    expect(applyHp(s, 0, 10)).toBe(s)
  })

  it('換寶可夢：滿血時補到新上限，受傷時保留目前 HP', () => {
    const fresh = setPokemon(createHpState(), 0, 'venusaur', 180)
    expect(fresh.sides[0]).toEqual({ pokemonId: 'venusaur', max: 180, hp: 180 })
    const hurt = setPokemon(applyHp(createHpState(), 0, -50), 0, 'ivysaur', 150)
    expect(hurt.sides[0]).toEqual({ pokemonId: 'ivysaur', max: 150, hp: 70 })
    const lower = setPokemon(setPokemon(createHpState(), 0, 'venusaur', 180), 0, 'bulbasaur', 120)
    expect(lower.sides[0].hp).toBe(120)
  })

  it('重新開始回到上限，寶可夢不變；可以一步一步復原', () => {
    let s = setPokemon(createHpState(), 1, 'venusaur', 180)
    s = applyHp(s, 1, -30)
    s = applyHp(s, 0, -20)
    s = resetHp(s)
    expect(s.sides.map((x) => x.hp)).toEqual([120, 180])
    s = undoHp(s)
    expect(s.sides.map((x) => x.hp)).toEqual([100, 150])
    s = undoHp(undoHp(undoHp(s)))
    expect(s.sides[1]).toEqual({ pokemonId: null, max: 120, hp: 120 })
    expect(undoHp(s)).toBe(s)
  })

  it('復原紀錄有上限', () => {
    let s = createHpState()
    for (let i = 0; i < MAX_HISTORY + 20; i++) s = applyHp(applyHp(s, 0, -10), 0, 10)
    expect(s.history.length).toBe(MAX_HISTORY)
  })

  it('讀回存檔；壞掉或不合理的值就重新開始', () => {
    const s = applyHp(createHpState(), 0, -40)
    expect(parseHpState(JSON.stringify(s))).toEqual(s)
    expect(parseHpState('nope')).toEqual(createHpState())
    expect(parseHpState(JSON.stringify({ sides: [{ max: 120, hp: 200, pokemonId: null }, { max: 120, hp: 1, pokemonId: null }] }))).toEqual(createHpState())
    expect(parseHpState(null)).toEqual(createHpState())
  })
})
