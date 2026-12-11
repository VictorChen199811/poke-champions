import { describe, expect, it } from 'vitest'
import chips from '../../../../plakoro-battle/src/data/chips.json'
import productData from '../../../../plakoro-battle/src/data/products.json'
import {
  blankEntries, changedKeys, emptyCells, listEntries, serializeChips, typeTotals, validateChips, withMissingProducts,
} from '../plakoroChips'

describe('plakoroChips', () => {
  it('網站打包的晶片資料通過檢查，輸出格式和原檔案一致', () => {
    expect(validateChips(chips)).toEqual([])
    expect(JSON.parse(serializeChips(chips))).toEqual(chips)
    expect(serializeChips(chips).endsWith('}\n')).toBe(true)
  })

  it('缺資料的探險盒組每一隻各準備 2 片雙能量、2 片單能量的空白格子', () => {
    const product = { id: 'eb09', category: 'explore', pokemon: ['a', 'b'], contents: [{ item: 'chip', count: 4 }] }
    const blank = blankEntries(product)
    expect(blank.kind).toBe('pack')
    expect(blank.contents.a).toEqual({ verified: false, single: [null, null], double: [[null, null], [null, null]] })
  })

  it('缺資料的一般商品依能量骰與晶片數量準備格子', () => {
    const product = { id: 'st99', category: 'start', contents: [{ item: 'energyDie', count: 3 }, { item: 'chip', count: 18 }] }
    const { entry } = blankEntries(product)
    expect(entry.fixed.convex).toHaveLength(3)
    expect(entry.fixed.concave).toHaveLength(3)
    expect(entry.double).toHaveLength(9)
    expect(entry.single).toHaveLength(9)
    expect(emptyCells(entry)).toBe(3 + 3 + 18 + 9)
  })

  it('補上缺的商品，周邊不算；沒填完的格子會擋住存檔', () => {
    const { draft, added } = withMissingProducts(chips, productData.products)
    expect(added.every((id) => productData.products.find((p) => p.id === id).category !== 'goods')).toBe(true)
    if (added.length) expect(validateChips(draft).some((p) => p.includes('格沒填'))).toBe(true)
    // 原本的資料沒有被改到
    expect(validateChips(chips)).toEqual([])
  })

  it('列出改動的項目，固定面要符合凸凹面規則', () => {
    const draft = structuredClone(chips)
    draft.products.st01.verified = false
    expect(changedKeys(chips, draft)).toEqual(['st01'])
    draft.products.st01.fixed.convex[0] = 'dark'
    expect(validateChips(draft)).toEqual(['st01：固定面的能量不符合凸凹面規則'])
    expect(listEntries(chips).some((x) => x.key.startsWith('eb01:'))).toBe(true)
  })

  it('合計各能量的片數，雙能量兩半各算一次', () => {
    expect(typeTotals({ single: ['fire', 'grass'], double: [['fire', 'fire']] })).toEqual([['fire', 3], ['grass', 1]])
  })
})
