import { describe, it, expect } from 'vitest'
import { createLocalBattleSource } from '../battleSource.js'
import { chooseAiAction, autoDice, randomSetup, energyPriority } from '../ai.js'
import { energySuccessRate, faceGroupRate } from '../probability.js'
import { createBattle, validateDie, playablePokemon, legalMoves, db } from '../../engine/index.js'
import { MOVES, POKEMON } from '../names.js'
import cards from '../../data/cards.json'

const seeded = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 2 ** 32
}
const idOf = (pokemon, nameJa) => cards.moves.find((m) => m.pokemon === pokemon && m.nameJa === nameJa).id

describe('機率', () => {
  const electric = { fixed: ['electric', 'fighting'], single: ['electric', 'electric'], double: [['electric', 'electric'], ['electric', 'electric']] }

  it('能量成功率與手算一致', () => {
    // 每顆骰 5/6 面有雷：需要 1 個雷時，三顆全沒中的機率是 (1/6)^3
    expect(energySuccessRate([electric, electric, electric], ['electric'])).toBeCloseTo(1 - (1 / 6) ** 3)
    // 一顆骰最多出 2 個雷，一顆骰不可能湊到 3 個
    expect(energySuccessRate([electric], ['electric', 'electric', 'electric'])).toBe(0)
    // 兩個無色：一顆骰要擲到雙能量晶片的面（2/6）
    expect(energySuccessRate([electric], ['normal', 'normal'])).toBeCloseTo(2 / 6)
    expect(energySuccessRate([], ['electric'])).toBe(0)
  })

  it('角色骰各組的機率以六面平均計算', () => {
    expect(faceGroupRate(['stand', 'back'])).toBeCloseTo(1 / 3)
  })
})

describe('自動配骰與電腦配置', () => {
  it('以招式最常用的能量為主，產生的骰子一定合法', () => {
    for (const p of playablePokemon()) {
      const moves = p.moves.slice(0, 4).map((m) => m.id)
      const dice = autoDice(moves)
      expect(dice).toHaveLength(3)
      dice.forEach((die) => expect(() => validateDie(die)).not.toThrow())
      expect(dice[0].fixed[0]).toBe(energyPriority(moves)[0])
    }
  })

  it('隨機對手一定能開戰，且可以排除指定的寶可夢', () => {
    const rng = seeded(7)
    for (let i = 0; i < 40; i++) {
      const cpu = randomSetup(rng, 'pikachu')
      expect(cpu.pokemonId).not.toBe('pikachu')
      expect(() => createBattle({ players: [cpu, randomSetup(rng)] })).not.toThrow()
    }
  })
})

describe('電腦出招', () => {
  const setup = () => ({
    players: [
      { pokemonId: 'pikachu', moves: ['かじる', 'でんきショック', 'かみなり', 'アイアンテール'].map((n) => idOf('pikachu', n)), dice: autoDice([idOf('pikachu', 'かじる')]) },
      { pokemonId: 'eevee', moves: ['しっぽではたく', 'たいあたり', 'とっしん', 'かみつく'].map((n) => idOf('eevee', n)), dice: autoDice([idOf('eevee', 'たいあたり')]) },
    ],
  })

  it('各難度都只會選合法的招式', () => {
    const rng = seeded(3)
    for (const level of ['easy', 'normal', 'hard']) {
      const state = createBattle(setup())
      const action = chooseAiAction(state, level, rng)
      expect(action.type).toBe('useMove')
      expect(legalMoves(state)).toContain(action.moveId)
    }
  })

  it('普通難度不會選能量完全湊不出來的招式', () => {
    // 皮卡丘的骰子沒有鋼能量，鐵尾的成功率是 0
    const state = createBattle(setup())
    const rng = seeded(11)
    for (let i = 0; i < 10; i++) {
      expect(chooseAiAction(state, 'normal', rng).moveId).not.toBe(idOf('pikachu', 'アイアンテール'))
    }
  })

  it('要封鎖招式時，選對手下一回合能用的最高傷害招式', () => {
    const base = setup()
    base.players[0] = { pokemonId: 'mew', moves: ['ねんりき', 'サイケこうせん', 'メモリースキップ', 'サイコショット'].map((n) => idOf('mew', n)), dice: autoDice([idOf('mew', 'ねんりき')]) }
    const state = createBattle(base)
    state.phase = 'chooseLock'
    const action = chooseAiAction(state, 'normal', seeded(1))
    expect(action).toMatchObject({ type: 'lockMove', moveId: idOf('eevee', 'とっしん') })
  })
})

describe('本機對戰來源', () => {
  const players = () => [randomSetup(seeded(21), null), randomSetup(seeded(22), null)]

  it('電腦先攻時，start() 之後會先送出開場狀態，再送出電腦的動作', () => {
    const source = createLocalBattleSource({ setup: { players: players(), firstPlayer: 1 }, level: 'easy', rng: seeded(5) })
    const batches = []
    source.subscribe((b) => batches.push(b))
    source.start()
    expect(batches[0]).toMatchObject({ actor: null, events: [] })
    expect(batches.length).toBeGreaterThanOrEqual(2)
    expect(batches[1].actor).toBe(1)
    // 停下來時一定是輪到玩家，或已分出勝負
    const state = source.getState()
    expect(state.phase === 'finished' || state.active === 0).toBe(true)
  })

  it('玩家只能送自己的動作，不合法時 reject 且狀態不變', async () => {
    const source = createLocalBattleSource({ setup: { players: players(), firstPlayer: 0 }, level: 'easy', rng: seeded(5) })
    source.start()
    const before = source.getState()
    await expect(source.submit({ type: 'useMove', moveId: 'no-such-move' })).rejects.toThrow()
    expect(source.getState()).toBe(before)
    // 就算動作裡寫了對手的編號，也一律當成自己的動作
    await source.submit({ type: 'useMove', player: 1, moveId: legalMoves(before, 0)[0] })
    expect(source.getState().players[0].lastTurn).not.toBeNull()
  })

  it('一路送出合法動作可以打完整場，每一批的事件都對得上狀態', async () => {
    const rng = seeded(99)
    const source = createLocalBattleSource({ setup: { players: players(), firstPlayer: 0 }, level: 'normal', rng })
    const hp = source.getState().players.map((p) => p.hp)
    source.subscribe(({ state, events }) => {
      // 畫面就是照這些事件加減 HP；加總後必須等於引擎的狀態
      for (const e of events) {
        if (e.type === 'damage' || e.type === 'selfDamage') hp[e.target] -= e.amount
        if (e.type === 'heal') hp[e.target] += e.amount
      }
      expect(hp).toEqual(state.players.map((p) => p.hp))
    })
    source.start()
    for (let i = 0; i < 300 && source.getState().phase !== 'finished'; i++) {
      const state = source.getState()
      expect(state.active).toBe(0)
      await source.submit(
        state.phase === 'chooseLock'
          ? { type: 'lockMove', moveId: state.players[1].moves[0] }
          : { type: 'useMove', moveId: legalMoves(state, 0)[0] },
      )
    }
    expect(source.getState().phase).toBe('finished')
  })

  it('dispose 之後不再接受動作', async () => {
    const source = createLocalBattleSource({ setup: { players: players(), firstPlayer: 0 }, rng: seeded(5) })
    source.dispose()
    await expect(source.submit({ type: 'useMove', moveId: 'x' })).rejects.toThrow()
  })
})

describe('顯示名稱', () => {
  it('第一批的寶可夢與招式都有中英文名稱', () => {
    for (const p of playablePokemon()) {
      expect(POKEMON[p.id], p.id).toBeTruthy()
      for (const m of p.moves) expect(MOVES[m.nameJa], m.nameJa).toHaveLength(2)
    }
    expect(db.pokemon.size).toBeGreaterThan(0)
  })
})

describe('圖鑑資料', () => {
  it('每隻寶可夢與每張招式都有中英文名稱與圖片', async () => {
    const { DEX, DEX_STATS } = await import('../dex.js')
    const { PRODUCTS } = await import('../names.js')
    expect(DEX_STATS).toEqual({ pokemon: 29, moves: 235, playable: 11 })
    for (const p of DEX) {
      expect(POKEMON[p.id]?.['zh-TW'], p.id).toBeTruthy()
      expect(POKEMON[p.id]?.en, p.id).toBeTruthy()
      expect(POKEMON[p.id]?.image, p.id).toMatch(/^https:\/\//)
      expect(p.groups.reduce((n, g) => n + g.moves.length, 0)).toBe(p.moves.length)
      for (const m of p.moves) {
        expect(MOVES[m.nameJa], m.nameJa).toHaveLength(2)
        for (const id of m.products) expect(PRODUCTS[id], id).toBeTruthy()
      }
    }
  })
})
