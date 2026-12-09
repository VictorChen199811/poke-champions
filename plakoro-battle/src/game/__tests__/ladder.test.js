import { describe, it, expect } from 'vitest'
import trainers from '../../data/trainers.json'
import {
  applyResult, newProgress, startSeason, loadProgress, seasonOf, seasonStart, betterProgress, standingScore,
  npcStandings, leaderboard, pickOpponent, eloAfter, STEPS, CHAMPION_START, DROP_TO_POINTS,
} from '../rank/ladder.js'

const at = (over) => ({ ...newProgress('2026-12'), ...over })

describe('天梯分數', () => {
  it('贏 +20，連勝每場多 +5，最多 +35；輸了連勝歸零', () => {
    let p = newProgress('2026-12')
    const gains = []
    for (let i = 0; i < 5; i++) {
      const r = applyResult(p, true)
      gains.push(r.delta)
      p = r.progress
    }
    expect(gains).toEqual([20, 25, 30, 35, 35])
    p = applyResult(p, false).progress
    expect(p.streak).toBe(0)
    expect(applyResult(p, true).delta).toBe(20)
  })

  it('滿 100 分升一個小段，多出來的帶過去；Ⅰ 升到下一級的 Ⅲ', () => {
    let r = applyResult(at({ points: 90 }), true)
    expect(r.progress).toMatchObject({ tier: 'poke', sub: 2, points: 10 })
    expect(r.change).toBe('up')
    r = applyResult(at({ sub: 1, points: 95 }), true)
    expect(r.progress).toMatchObject({ tier: 'great', sub: 3, points: 15 })
  })

  it('大師球級 Ⅰ 滿分進冠軍級，積分從 1500 開始', () => {
    const r = applyResult(at({ tier: 'master', sub: 1, points: 90 }), true)
    expect(r.change).toBe('champion')
    expect(r.progress).toMatchObject({ tier: 'champion', rating: CHAMPION_START, points: 0 })
  })

  it('輸了扣分，最低 0 分；Ⅱ、Ⅲ 不會掉段，Ⅰ 在 0 分再輸掉回 Ⅱ', () => {
    expect(applyResult(at({ tier: 'great', points: 40 }), false)).toMatchObject({ delta: -15, progress: { points: 25 } })
    expect(applyResult(at({ points: 5 }), false)).toMatchObject({ delta: -5, progress: { sub: 3, points: 0 } })
    expect(applyResult(at({ sub: 2, points: 0 }), false).progress).toMatchObject({ sub: 2, points: 0 })
    expect(applyResult(at({ tier: 'ultra', sub: 3, points: 0 }), false).progress).toMatchObject({ tier: 'ultra', sub: 3 })
    const r = applyResult(at({ sub: 1, points: 0 }), false)
    expect(r.change).toBe('down')
    expect(r.progress).toMatchObject({ sub: 2, points: DROP_TO_POINTS })
    // Ⅰ 還有分數時只扣到 0
    expect(applyResult(at({ sub: 1, points: 5 }), false).progress).toMatchObject({ sub: 1, points: 0 })
  })

  it('冠軍級用 Elo：贏了加、輸了扣，不會掉回大師球級', () => {
    const p = at({ tier: 'champion', sub: null, rating: 1500 })
    expect(applyResult(p, true, { foeRating: 1500 }).delta).toBe(16)
    const lost = applyResult(p, false, { foeRating: 1500 })
    expect(lost.delta).toBe(-16)
    expect(lost.progress.tier).toBe('champion')
    expect(eloAfter(1500, 1700, true)).toBeGreaterThan(1516)
  })

  it('勝敗場數與最高段位', () => {
    let p = at({ sub: 1, points: 90 })
    p = applyResult(p, true).progress
    p = applyResult(p, false).progress
    expect(p).toMatchObject({ wins: 1, losses: 1, best: 3 })
  })
})

describe('賽季與存檔', () => {
  it('每月一季（台灣時間）', () => {
    expect(seasonOf(new Date('2026-11-30T16:00:00Z'))).toBe('2026-12')
    expect(seasonOf(new Date('2026-11-30T15:59:59Z'))).toBe('2026-11')
    expect(seasonStart('2026-12')).toBe(Date.parse('2026-11-30T16:00:00Z'))
  })

  it('換季往下掉三個小段，冠軍級掉回大師球級', () => {
    expect(startSeason(at({ tier: 'ultra', sub: 2, points: 50, wins: 9 }), '2027-01')).toMatchObject({ season: '2027-01', tier: 'great', sub: 2, points: 0, wins: 0 })
    expect(startSeason(at({ tier: 'champion', sub: null, rating: 1600 }), '2027-01')).toMatchObject({ tier: 'master', sub: 3, rating: null })
    expect(startSeason(at({ sub: 2 }), '2027-01')).toMatchObject({ tier: 'poke', sub: 3 })
  })

  it('讀存檔：壞掉的從頭開始，舊的季別自動換季', () => {
    expect(loadProgress('not json', '2026-12')).toEqual(newProgress('2026-12'))
    expect(loadProgress(JSON.stringify({ ...at({ sub: 7 }) }), '2026-12')).toEqual(newProgress('2026-12'))
    const old = at({ tier: 'great', sub: 1, points: 10 })
    expect(loadProgress(JSON.stringify(old), '2027-01')).toMatchObject({ season: '2027-01', tier: 'poke', sub: 1 })
    expect(loadProgress(JSON.stringify(old), '2026-12')).toEqual(old)
  })

  it('合併兩份進度取較好的', () => {
    const a = at({ tier: 'great', sub: 3, points: 10 })
    const b = at({ sub: 1, points: 90 })
    expect(betterProgress(a, b)).toBe(a)
    expect(betterProgress(null, b)).toBe(b)
    expect(standingScore(at({ tier: 'champion', rating: 1400 }))).toBeGreaterThan(standingScore(at({ tier: 'master', sub: 1, points: 99 })))
  })
})

describe('電腦訓練家的排行', () => {
  const now = Date.parse('2026-12-20T04:00:00Z')

  it('同一天大家看到的一樣，且都留在自己的級', () => {
    const a = npcStandings(trainers, now)
    expect(npcStandings(trainers, now + 1000)).toEqual(a)
    for (const s of a) expect(s.tier).toBe(s.trainer.tier)
  })

  it('每天會變動', () => {
    const a = npcStandings(trainers, now)
    const b = npcStandings(trainers, now + 24 * 3600 * 1000)
    expect(b).not.toEqual(a)
  })

  it('排行榜依段位與分數排序，把自己放進去', () => {
    const board = leaderboard(npcStandings(trainers, now), at({ tier: 'ultra', sub: 1, points: 99 }))
    expect(board[0].tier).toBe('champion')
    const me = board.find((r) => r.me)
    expect(board.filter((r) => r.me)).toHaveLength(1)
    expect(board.slice(me.rank).every((r) => standingScore(r) <= standingScore(me))).toBe(true)
    expect(board.map((r) => r.rank)).toEqual(board.map((_, i) => i + 1))
  })

  it('從自己的級抽對手，不連續遇到同一位；冠軍級挑積分接近的', () => {
    const standings = npcStandings(trainers, now)
    const p = at({ tier: 'great', sub: 2 })
    const first = pickOpponent(p, standings, () => 0)
    expect(first.trainer.tier).toBe('great')
    expect(pickOpponent(p, standings, () => 0, first.trainer.id).trainer.id).not.toBe(first.trainer.id)
    const champ = pickOpponent(at({ tier: 'champion', sub: null, rating: 1500 }), standings, () => 0.5)
    expect(champ.trainer.tier).toBe('champion')
  })

  it('段位順序共 12 個小段', () => {
    expect(STEPS).toHaveLength(12)
    expect(STEPS[0]).toEqual({ tier: 'poke', sub: 3 })
    expect(STEPS[11]).toEqual({ tier: 'master', sub: 1 })
  })
})
