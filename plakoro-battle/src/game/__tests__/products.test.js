import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import data from '../../data/products.json'
import cards from '../../data/cards.json'
import termsJa from '../../i18n/terms/products.ja.json'
import { productTerms, isUpcoming, releaseKey, PRODUCT_CATEGORIES } from '../products.js'

const translations = import.meta.glob('../../i18n/terms/products.*.json', { eager: true, import: 'default' })
const keysOf = (o) => Object.entries(o).flatMap(([g, v]) => Object.keys(v).map((k) => `${g}.${k}`)).sort()

describe('商品資料', () => {
  it('每項商品都有分類、名稱、已下載的圖片，結構欄位足以組出名稱', () => {
    const pokemonIds = new Set(cards.pokemon.map((p) => p.id))
    const moveIds = new Set(cards.moves.map((m) => m.id))
    expect(data.products.length).toBeGreaterThanOrEqual(26)
    const ids = new Set()
    for (const p of data.products) {
      expect(ids.has(p.id), p.id).toBe(false)
      ids.add(p.id)
      expect(PRODUCT_CATEGORIES, p.id).toContain(p.category)
      expect(termsJa.categories[p.category], p.id).toBeTruthy()
      expect(p.nameJa, p.id).toBeTruthy()
      expect(p.image, `${p.id} 沒有圖片`).toBeTruthy()
      expect(existsSync(resolve(process.cwd(), 'public/images/products', p.image)), `${p.image} 檔案不存在`).toBe(true)
      for (const id of [...p.featured, ...p.pokemon]) expect(pokemonIds.has(id), `${p.id} → ${id}`).toBe(true)
      for (const id of p.moveIds) expect(moveIds.has(id), `${p.id} → ${id}`).toBe(true)
      // 內容物的品項都要有對應的用詞，否則只能顯示日文原文
      for (const c of p.contents) expect(termsJa.items[c.item], `${p.id} 的「${c.nameJa}」沒有對應品項`).toBeTruthy()
      if (p.category === 'goods') {
        expect(termsJa.goods[p.goods], p.id).toBeTruthy()
        expect(p.color || p.featured.length, `${p.id} 沒有顏色或寶可夢可以區分`).toBeTruthy()
      } else {
        expect(p.no, p.id).toMatch(/^\d{2}$/)
        if (p.category !== 'explore') expect(p.featured.length, p.id).toBeGreaterThan(0)
      }
    }
  })

  it('發售日的排序與「尚未發售」判斷：只知道月份的算到月底', () => {
    const day = { release: { date: '2026-12-05', precision: 'day' } }
    const month = { release: { date: '2026-12', precision: 'month' } }
    const none = { release: { date: null, precision: 'unknown' } }
    expect(releaseKey(day) < releaseKey(month)).toBe(true)
    expect(releaseKey(month) < releaseKey(none)).toBe(true)
    expect(isUpcoming(day, '2026-12-05')).toBe(false)
    expect(isUpcoming(day, '2026-12-04')).toBe(true)
    expect(isUpcoming(month, '2026-12-20')).toBe(true)
    expect(isUpcoming(month, '2027-01-01')).toBe(false)
    expect(isUpcoming(none, '2030-01-01')).toBe(true)
  })

  it('沒有翻譯檔的語言退回日文用詞', () => {
    expect(productTerms('xx')).toEqual(termsJa)
    expect(productTerms('ja')).toEqual(termsJa)
  })

  for (const [path, tr] of Object.entries(translations)) {
    const locale = path.match(/products\.(.+)\.json$/)[1]
    it(`${locale} 的商品用詞和日文檔的項目一致`, () => {
      expect(keysOf(tr)).toEqual(keysOf(termsJa))
      for (const group of Object.values(tr)) for (const v of Object.values(group)) expect(v).toBeTruthy()
    })
  }
})

describe('商品照片', () => {
  it('列在資料裡的每一張都有對應的檔案', async () => {
    const data = (await import('../../data/products.json')).default
    const withGallery = data.products.filter((p) => p.gallery?.length)
    expect(withGallery.length).toBeGreaterThanOrEqual(12)
    for (const p of withGallery) {
      for (const file of p.gallery) expect(existsSync(resolve(process.cwd(), 'public/images/products', file)), `${file} 檔案不存在`).toBe(true)
    }
  })
})
