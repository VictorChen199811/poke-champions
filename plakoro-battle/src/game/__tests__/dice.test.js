import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import data from '../../data/dice.json'
import cards from '../../data/cards.json'
import products from '../../data/products.json'
import { DICE, DICE_SOURCES, DICE_FINISHES, DICE_TYPES, sourceGroup } from '../dice.js'

describe('骰子圖鑑資料', () => {
  it('每顆角色骰都對得上寶可夢與商品，圖片與縮圖都已下載', () => {
    const pokemonIds = new Set(cards.pokemon.map((p) => p.id))
    const productIds = new Set(products.products.map((p) => p.id))
    expect(data.dice.length).toBeGreaterThanOrEqual(95)
    const ids = new Set()
    for (const d of data.dice) {
      expect(ids.has(d.id), d.id).toBe(false)
      ids.add(d.id)
      expect(pokemonIds.has(d.pokemon), d.id).toBe(true)
      expect(productIds.has(d.product), `${d.id} → ${d.product}`).toBe(true)
      expect(['standard', 'clear', 'glitter'], d.id).toContain(d.finish)
      expect([null, 'A', 'B'], d.id).toContain(d.variant)
      for (const file of [d.image, d.thumb]) {
        expect(existsSync(resolve(process.cwd(), 'public/images/dice', file)), `${file} 檔案不存在`).toBe(true)
      }
    }
  })

  it('探險盒組的每隻寶可夢有 A、B 兩種造型各 3 種材質', () => {
    const boxes = data.dice.filter((d) => d.product.startsWith('eb'))
    const byPokemon = Map.groupBy(boxes, (d) => `${d.product}/${d.pokemon}`)
    expect(byPokemon.size).toBeGreaterThanOrEqual(12)
    for (const [key, dice] of byPokemon) {
      expect(dice.map((d) => `${d.variant}-${d.finish}`).sort(), key).toEqual(
        ['A-clear', 'A-glitter', 'A-standard', 'B-clear', 'B-glitter', 'B-standard'],
      )
    }
  })

  it('來源分組：探險盒組各自一組，套組依分類', () => {
    expect(sourceGroup('st04')).toBe('start')
    expect(sourceGroup('stdx01')).toBe('dxStart')
    expect(sourceGroup('es02')).toBe('evolution')
    expect(sourceGroup('eb02')).toBe('eb02')
    expect(DICE_SOURCES.slice(0, 3)).toEqual(['start', 'dxStart', 'evolution'])
    expect(DICE_SOURCES).toContain('eb01')
    expect(DICE.every((d) => DICE_SOURCES.includes(d.group))).toBe(true)
    expect(DICE_FINISHES).toEqual(['standard', 'clear', 'glitter'])
    expect(DICE_TYPES.length).toBeGreaterThan(5)
  })
})

describe('寶可夢的代表圖', () => {
  it('每隻寶可夢都用自己的角色骰照片，優先原色、A 款', async () => {
    const { pokemonDiceImage } = await import('../dice.js')
    for (const p of cards.pokemon) expect(pokemonDiceImage(p.id), p.id).toMatch(/images\/dice\/thumb\/.+\.webp$/)
    expect(pokemonDiceImage('pikachu')).toContain('thumb/st04-01.webp') // 啟程套組的原色骰，不是 DX 的透明骰
    expect(pokemonDiceImage('pinsir')).toContain('thumb/eb01-03-01.webp') // 探險盒組：A 款原色
    expect(pokemonDiceImage('no-such')).toBe('')
  })
})
