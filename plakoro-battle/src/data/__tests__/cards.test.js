import { describe, it, expect } from 'vitest'
import cards from '../cards.json'

const TYPES = ['grass', 'fire', 'water', 'electric', 'psychic', 'fighting', 'dark', 'steel', 'flying', 'dragon', 'normal']
const FACES = ['stand', 'handstand', 'back', 'front', 'left', 'right']

// 規則引擎目前承諾支援的效果種類；匯入腳本產生新種類時，這裡會先失敗提醒要補引擎
const EFFECT_KINDS = [
  'damage', 'damageFixed', 'damagePerSuccess', 'damagePerEnergy', 'damageMultiplier',
  'damagePerOpponentDice', 'damageByOpponentEnergy', 'copyOpponentLastMoveDamage',
  'selfDamage', 'cancelSelfDamage', 'noWeakness',
  'heal', 'healPerEnergy',
  'damageReduction', 'damageReductionPerEnergy', 'immunity',
  'energyDice', 'diceRolls', 'rerollDice', 'rerollDiceUntilFail', 'rerollOpponentEnergy',
  'lockMove', 'chooseOpponentMove', 'blockOpponentDice', 'forceOpponentDiceFace', 'opponentMoveFailsOnDice',
  'fail', 'repeatMove', 'lockOwnDiceFace', 'extraTurn', 'evolve', 'swapChips',
]

const allEffects = (move) => [...move.baseEffects, ...move.dice.flatMap((g) => g.effects)]

describe('PLAKORO 卡片資料', () => {
  it('寶可夢資料完整', () => {
    expect(cards.pokemon.length).toBeGreaterThanOrEqual(29)
    const ids = new Set()
    for (const p of cards.pokemon) {
      expect(ids.has(p.id), `寶可夢 id 重複：${p.id}`).toBe(false)
      ids.add(p.id)
      expect(TYPES, p.id).toContain(p.type)
      expect(TYPES, p.id).toContain(p.weakness)
      expect(p.hp, p.id).toBeGreaterThan(0)
    }
  })

  it('每張招式卡的欄位都合法', () => {
    const pokemonIds = new Set(cards.pokemon.map((p) => p.id))
    const ids = new Set()
    for (const m of cards.moves) {
      expect(ids.has(m.id), `招式 id 重複：${m.id}`).toBe(false)
      ids.add(m.id)
      expect(pokemonIds.has(m.pokemon), m.id).toBe(true)
      for (const t of m.cost) expect(TYPES, m.id).toContain(t)
      if (m.damage !== null) expect(m.damage % 10, m.id).toBe(0)

      const faces = m.dice.flatMap((g) => g.faces)
      expect(m.dice.length, `${m.id} 沒有角色骰效果`).toBeGreaterThan(0)
      expect(new Set(faces).size, `${m.id} 同一方向出現在兩組效果`).toBe(faces.length)
      for (const f of faces) expect(FACES, m.id).toContain(f)
    }
  })

  it('每段效果文字都已轉成引擎認得的效果', () => {
    for (const m of cards.moves) {
      if (m.baseText) expect(m.baseEffects.length, `${m.id} 招式效果未解析`).toBeGreaterThan(0)
      for (const g of m.dice) expect(g.effects.length, `${m.id} 角色骰效果未解析：${g.text}`).toBeGreaterThan(0)
      for (const e of allEffects(m)) expect(EFFECT_KINDS, `${m.id} ${e.kind}`).toContain(e.kind)
    }
  })

  it('第一批是啟程套組 01–11：11 隻寶可夢、各 7 張招式、HP 120', () => {
    const first = cards.pokemon.filter((p) => p.firstBatch)
    expect(first).toHaveLength(11)
    for (const p of first) {
      expect(p.hp, p.id).toBe(120)
      expect(cards.moves.filter((m) => m.firstBatch && m.pokemon === p.id), p.id).toHaveLength(7)
    }
  })

  it('與官方卡圖核對過的卡片', () => {
    // 皮卡丘「10まんボルト」：卡面有兩組角色骰效果
    const thunderbolt = cards.moves.find((m) => m.id === 'st04-01-04')
    expect(thunderbolt.nameJa).toBe('10まんボルト')
    expect(thunderbolt.cost).toEqual(['electric', 'electric', 'electric'])
    expect(thunderbolt.damage).toBe(30)
    expect(thunderbolt.dice).toMatchObject([
      { faces: ['stand', 'left', 'right'], effects: [{ kind: 'damage', amount: 30 }] },
      { faces: ['handstand', 'back', 'front'], effects: [{ kind: 'energyDice', target: 'self', delta: -2 }] },
    ])
  })
})
