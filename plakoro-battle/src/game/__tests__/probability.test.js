import { describe, it, expect } from 'vitest'
import { energySuccessRate, energySuccessRateWithExtra } from '../probability.js'
import { createBattle, applyAction, createRoller, playablePokemon, MOVES_PER_BATTLE } from '../../engine/index.js'
import { chooseAiAction } from '../ai.js'
import { autoDice } from '../ai.js'

const fire = { fixed: ['fire', 'dark'], single: ['fire', 'fire'], double: [['fire', 'fire'], ['fire', 'dark']] }
const water = { fixed: ['water', 'dark'], single: ['water', 'water'], double: [['water', 'water'], ['water', 'dark']] }

describe('多擲時的能量成功率', () => {
  it('不多擲時和一般的算法相同', () => {
    const dice = [fire, fire, water]
    expect(energySuccessRateWithExtra(dice, ['fire', 'fire', 'water'], 0)).toBe(energySuccessRate(dice, ['fire', 'fire', 'water']))
  })

  it('看過結果再選，不會比一開始就決定多擲哪一顆差；骰子不同時通常更好', () => {
    const dice = [fire, fire, water]
    const cost = ['fire', 'fire', 'water', 'water']
    const twoStep = energySuccessRateWithExtra(dice, cost, 1)
    const fixedBest = Math.max(...dice.map((d) => energySuccessRate([...dice, d], cost)))
    expect(twoStep).toBeGreaterThan(fixedBest)
    expect(twoStep).toBeLessThanOrEqual(1)
  })

  it('三顆骰子都一樣時，選哪一顆都沒差', () => {
    const dice = [fire, fire, fire]
    const cost = ['fire', 'fire', 'fire', 'fire']
    expect(energySuccessRateWithExtra(dice, cost, 1)).toBeCloseTo(energySuccessRate([...dice, fire], cost), 10)
  })
})

describe('電腦對手遇到多擲', () => {
  it('每個難度都會選出合法的骰子，把回合打完', () => {
    const mon = playablePokemon()[0]
    const moves = mon.moves.slice(0, MOVES_PER_BATTLE).map((m) => m.id)
    const side = { pokemonId: mon.id, moves, dice: autoDice(moves) }
    for (const level of ['easy', 'normal', 'hard']) {
      let seed = 7
      const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      let state = createBattle({ players: [side, side], firstPlayer: 0 })
      state.turn = 2
      state.players[0].current.energyDelta = 2
      // 第一次什麼都沒擲出來，一定要選多擲的骰子
      const roller = { ...createRoller(rng), energy: () => [] }
      state = applyAction(state, chooseAiAction(state, level, rng), roller).state
      expect(state.pending, level).toMatchObject({ kind: 'extraEnergy', player: 0, count: 2 })
      state = applyAction(state, chooseAiAction(state, level, rng), roller).state
      expect(state.pending?.kind, level).not.toBe('extraEnergy')
    }
  })
})
