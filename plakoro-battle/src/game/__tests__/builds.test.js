import { describe, it, expect } from 'vitest'
import { playablePokemon, MOVES_PER_BATTLE } from '../../engine/index.js'
import { autoDice } from '../ai.js'
import { checkSetup, setupFromPlayer, parseBuilds, upsertBuild, parseOwned, cleanName, MAX_BUILDS, BUILD_NAME_MAX } from '../account/builds.js'

const mon = playablePokemon()[0]
const moves = mon.moves.slice(0, MOVES_PER_BATTLE).map((m) => m.id)
const setup = () => ({ pokemonId: mon.id, moves: [...moves], dice: autoDice(moves), stageMoves: {}, extraDice: [] })

describe('構築的檢查', () => {
  it('合法的配置原樣通過，並且是一份複本', () => {
    const input = setup()
    const out = checkSetup(input)
    expect(out).toMatchObject({ pokemonId: mon.id, moves, diceManual: false })
    out.dice[0].single[0] = 'changed'
    expect(input.dice[0].single[0]).not.toBe('changed')
  })

  it('不存在的寶可夢、別隻寶可夢的招式、骰子數不對、沒出過的雙能量晶片都不通過', () => {
    expect(checkSetup(null)).toBeNull()
    expect(checkSetup({ ...setup(), pokemonId: 'missingno' })).toBeNull()
    expect(checkSetup({ ...setup(), moves: ['not-a-move'] })).toBeNull()
    expect(checkSetup({ ...setup(), dice: setup().dice.slice(0, 2) })).toBeNull()
    const bad = setup()
    bad.dice[0].double[0] = ['dragon', 'normal']
    expect(checkSetup(bad)).toBeNull()
  })

  it('開戰用的玩家配置轉成存檔後仍然合法，進化階段的招式照寶可夢分開存', () => {
    const player = { ...setup(), stages: [{ pokemonId: 'next', moves: ['a', 'b'] }], extraDice: [autoDice(moves)[0]] }
    const saved = setupFromPlayer(player)
    expect(saved.stageMoves).toEqual({ next: ['a', 'b'] })
    expect(saved.diceManual).toBe(true)
    expect(checkSetup(saved)).not.toBeNull()
  })
})

describe('構築清單', () => {
  it('新增放在最前面，同一個 id 是更新', () => {
    let list = upsertBuild([], { name: '  第一組  ', setup: setup() }, 1)
    list = upsertBuild(list, { name: '第二組', setup: setup() }, 2)
    expect(list.map((b) => b.name)).toEqual(['第二組', '第一組'])
    list = upsertBuild(list, { id: list[1].id, name: '改名', setup: setup() }, 3)
    expect(list.map((b) => b.name)).toEqual(['第二組', '改名'])
    expect(list[1].updatedAt).toBe(3)
  })

  it('名稱空白、配置不合法、超過上限都會拒絕', () => {
    expect(() => upsertBuild([], { name: '   ', setup: setup() })).toThrow('name')
    expect(() => upsertBuild([], { name: 'x', setup: { pokemonId: 'missingno' } })).toThrow('invalid')
    let list = []
    for (let i = 0; i < MAX_BUILDS; i++) list = upsertBuild(list, { name: `b${i}`, setup: setup() })
    expect(() => upsertBuild(list, { name: 'one more', setup: setup() })).toThrow('limit')
    // 滿了還是可以更新既有的
    expect(upsertBuild(list, { id: list[0].id, name: 'ok', setup: setup() })).toHaveLength(MAX_BUILDS)
  })

  it('存進去再讀出來是一樣的；壞掉的資料與不合法的構築會被略過', () => {
    const list = upsertBuild([], { name: '皮卡丘速攻', setup: setup() }, 5)
    expect(parseBuilds(JSON.stringify(list))).toEqual(list)
    expect(parseBuilds('not json')).toEqual([])
    expect(parseBuilds(undefined)).toEqual([])
    expect(parseBuilds(JSON.stringify([...list, { id: 'x', name: '壞的', setup: { pokemonId: 'missingno' } }, { ...list[0] }]))).toEqual(list)
  })

  it('名稱會去掉頭尾空白並限制長度', () => {
    expect(cleanName('  a   b ')).toBe('a b')
    expect(cleanName('x'.repeat(99))).toHaveLength(BUILD_NAME_MAX)
  })

  it('放滿上限的構築不會超過資料庫規則允許的長度', () => {
    let list = []
    const big = { ...setup(), stageMoves: { a: moves, b: moves }, extraDice: autoDice(moves).slice(0, 2) }
    for (let i = 0; i < MAX_BUILDS; i++) list = upsertBuild(list, { name: '名'.repeat(BUILD_NAME_MAX - 2) + String(i).padStart(2, '0'), setup: big })
    expect(JSON.stringify(list).length).toBeLessThan(60000)
  })
})

describe('收藏清單', () => {
  it('只留下圖鑑裡有的骰子，重複的只算一次', () => {
    const valid = new Set(['a', 'b'])
    expect(parseOwned('["a","a","zzz","b"]', valid)).toEqual(['a', 'b'])
    expect(parseOwned('{}', valid)).toEqual([])
    expect(parseOwned('oops', valid)).toEqual([])
  })
})
