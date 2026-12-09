import { describe, it, expect } from 'vitest'
import { summarize, tierOf, WIN_RATES } from '../winRates.js'
import { playablePokemon } from '../../engine/index.js'
import { simulatePair, seededRng } from '../simulate.js'

const fake = {
  pokemon: ['a', 'b', 'c'],
  wins: [[null, 7, 6], [3, null, 5], [4, 5, null]],
  played: [[null, 10, 10], [10, null, 10], [10, 10, null]],
  moves: { a: { m1: [150, 90], m2: [50, 40] }, b: {}, c: {} },
  first: { games: 30, wins: 18 },
  totalGames: 30, gamesPerPair: 10, avgTurns: 8, generatedAt: '2026-12-09',
}

describe('勝率整理', () => {
  it('平均勝率、排名與對各對手的勝率', () => {
    const s = summarize(fake)
    expect(s.order).toEqual(['a', 'c', 'b'])
    expect(s.byId.get('a').rate).toBeCloseTo(0.65)
    expect(s.byId.get('a').matchups.map((m) => m.id)).toEqual(['b', 'c'])
    expect(s.rateOf('b', 'a')).toBeCloseTo(0.3)
    expect(s.rateOf('a', 'a')).toBeNull()
    expect(s.firstRate).toBeCloseTo(0.6)
  })

  it('樣本太少的招式不列出', () => {
    expect(summarize(fake).byId.get('a').moves.map((m) => m.id)).toEqual(['m1'])
  })

  it('分級門檻', () => {
    expect(tierOf(0.6)).toBe('S')
    expect(tierOf(0.5)).toBe('B')
    expect(tierOf(0.1)).toBe('D')
  })

  it('站上的資料涵蓋目前所有能對戰的寶可夢，且雙方勝場加起來等於場數', () => {
    const ids = playablePokemon().map((p) => p.id).sort()
    expect([...WIN_RATES.order].sort()).toEqual(ids)
    for (const a of WIN_RATES.order) {
      for (const b of WIN_RATES.order) {
        if (a === b) continue
        expect(WIN_RATES.rateOf(a, b) + WIN_RATES.rateOf(b, a)).toBeCloseTo(1, 6)
      }
    }
  })
})

describe('勝率模擬', () => {
  it('同一個種子結果相同，先後攻各半', () => {
    const [a, b] = playablePokemon()
    const r1 = simulatePair(a, b, { games: 4, level: 'easy', seed: 5 })
    const r2 = simulatePair(a, b, { games: 4, level: 'easy', seed: 5 })
    expect(r1).toEqual(r2)
    expect(r1.games).toBeGreaterThan(0)
    expect(r1.aWins).toBeLessThanOrEqual(r1.games)
  })

  it('seededRng 落在 0～1', () => {
    const rng = seededRng(3)
    for (let i = 0; i < 100; i++) {
      const x = rng()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
    }
  })
})
