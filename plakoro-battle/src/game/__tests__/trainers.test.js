import { describe, it, expect } from 'vitest'
import trainers from '../../data/trainers.json'
import names from '../../data/trainer-names.json'
import zhTW from '../../i18n/locales/zh-TW.json'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'
import { createBattle, playablePokemon } from '../../engine/index.js'
import { RANK_TIERS, TEAM_SIZE, CLASS_GENDER, buildTrainers, pickMember, simulateMatch, coverScore, tierPool } from '../rank/trainers.js'
import { WIN_RATES } from '../winRates.js'

describe('天梯電腦訓練家', () => {
  it('每一級都有訓練家，難度與段位設定一致', () => {
    for (const tier of RANK_TIERS) {
      const list = trainers.filter((t) => t.tier === tier.id)
      expect(list.length, tier.id).toBeGreaterThan(0)
      for (const t of list) expect(t.level).toBe(tier.level)
    }
  })

  it('每隊三隻不同的寶可夢，配置都是引擎接受的合法配置', () => {
    const playable = new Set(playablePokemon().map((p) => p.id))
    for (const t of trainers) {
      expect(t.team).toHaveLength(TEAM_SIZE)
      expect(new Set(t.team.map((s) => s.pokemonId)).size).toBe(TEAM_SIZE)
      for (const s of t.team) {
        expect(playable.has(s.pokemonId), `${t.id} ${s.pokemonId}`).toBe(true)
        expect(s.moves).toHaveLength(4)
        expect(() => createBattle({ players: [s, s], firstPlayer: 0 }), t.id).not.toThrow()
      }
    }
  })

  it('id 與名字不重複，三種語言都有名字與職業名稱', () => {
    expect(new Set(trainers.map((t) => t.id)).size).toBe(trainers.length)
    expect(new Set(trainers.map((t) => t.name['zh-TW'])).size).toBe(trainers.length)
    for (const t of trainers) {
      for (const [loc, msgs] of Object.entries({ 'zh-TW': zhTW, en, ja })) {
        expect(t.name[loc], `${t.id} ${loc}`).toBeTruthy()
        expect(msgs.rankLadder.classes[t.trainerClass], `${t.trainerClass} ${loc}`).toBeTruthy()
      }
    }
  })

  it('職業的性別和名字清單相符', () => {
    for (const t of trainers) {
      const g = CLASS_GENDER[t.trainerClass]
      if (g) expect(names[g]['zh-TW'], t.id).toContain(t.name['zh-TW'])
    }
  })

  it('段位名稱三種語言都有', () => {
    for (const msgs of [zhTW, en, ja]) for (const tier of RANK_TIERS) expect(msgs.rankLadder.tiers[tier.id]).toBeTruthy()
  })

  it('同樣的種子產生同樣的名單', () => {
    expect(buildTrainers(WIN_RATES, { names })).toEqual(buildTrainers(WIN_RATES, { names }))
  })

  it('越高的級，寶可夢池的平均勝率越高', () => {
    const avg = (tier) => {
      const pool = tierPool(tier, WIN_RATES)
      return pool.reduce((s, id) => s + WIN_RATES.byId.get(id).rate, 0) / pool.length
    }
    const avgs = RANK_TIERS.map(avg)
    for (let i = 1; i < avgs.length; i++) expect(avgs[i]).toBeGreaterThan(avgs[i - 1])
  })

  it('三戰兩勝：大師球級以上依玩家剩下的寶可夢派最相剋的一隻，用過的不再派', () => {
    const master = trainers.find((t) => t.tier === 'master')
    const foeLeft = ['chansey', 'lucario']
    const i = pickMember(master, { foeLeft }, WIN_RATES, () => 0)
    const value = (s) => foeLeft.reduce((sum, f) => sum + (WIN_RATES.rateOf(s.pokemonId, f) ?? 0.5), 0)
    expect(value(master.team[i])).toBe(Math.max(...master.team.map(value)))
    const j = pickMember(master, { used: [i], foeLeft }, WIN_RATES, () => 0)
    expect(j).not.toBe(i)
    expect(pickMember(master, { used: [0, 1], foeLeft }, WIN_RATES)).toBe(2)
  })

  it('三戰兩勝：精靈球級從沒用過的隊伍隨機挑', () => {
    const poke = trainers.find((t) => t.tier === 'poke')
    expect(pickMember(poke, { used: [2] }, WIN_RATES, () => 0.99)).toBe(1)
    expect(() => pickMember(poke, { used: [0, 1, 2] }, WIN_RATES)).toThrow()
  })

  it('模擬一場三戰兩勝會分出勝負，每隻最多上場一次', () => {
    const t = trainers.find((x) => x.tier === 'great')
    const foeTeam = trainers.find((x) => x.tier === 'poke').team
    const calls = []
    const fakeGame = (setups) => { calls.push(setups); return { winner: calls.length % 2 } }
    const winner = simulateMatch(t, foeTeam, WIN_RATES, fakeGame, 'normal', () => 0.3)
    expect([0, 1]).toContain(winner)
    expect(calls).toHaveLength(3)
    expect(new Set(calls.map((c) => c[0].pokemonId)).size).toBe(3)
    expect(new Set(calls.map((c) => c[1].pokemonId)).size).toBe(3)
  })

  it('互補組隊的涵蓋分數不低於單隻最強', () => {
    const team = trainers.find((t) => t.tier === 'champion').team.map((s) => s.pokemonId)
    expect(coverScore(team, WIN_RATES)).toBeGreaterThanOrEqual(Math.max(...team.map((id) => coverScore([id], WIN_RATES))))
  })
})
