import { describe, expect, it } from 'vitest'
import { ITEM_JAPANESE_NAME_OVERRIDES, ITEM_DISPLAY_FALLBACKS, applyItemNameOverride, applyItemNameOverrides } from '../../data/itemNameOverrides'
import { buildItemLookupMap, itemFromMetaLabel } from '../itemCatalog'

describe('item name overrides', () => {
  it('fills a missing Japanese name', () => {
    const item = { name: 'latiasite', displayName: 'Latiasite', chineseName: '拉帝亞斯進化石', japaneseName: null }
    expect(applyItemNameOverride(item)).toEqual({ ...item, japaneseName: 'ラティアスナイト' })
    expect(item.japaneseName).toBeNull() // 不改動原物件
  })

  it('replaces a Japanese name that differs from the official one', () => {
    expect(applyItemNameOverride({ name: 'clefablite', japaneseName: 'ピクシーナイト' }).japaneseName).toBe('ピクシナイト')
  })

  it('leaves other items, already-correct items and non-objects alone', () => {
    const sitrus = { name: 'sitrus-berry', japaneseName: 'オボンのみ' }
    expect(applyItemNameOverride(sitrus)).toBe(sitrus)
    const fixed = { name: 'latiosite', japaneseName: 'ラティオスナイト' }
    expect(applyItemNameOverride(fixed)).toBe(fixed)
    expect(applyItemNameOverride(null)).toBeNull()
    expect(applyItemNameOverride('latiasite')).toBe('latiasite')
  })

  it('maps lists and passes through anything that is not a list', () => {
    const out = applyItemNameOverrides([{ name: 'Heatranite' }, { name: 'leftovers', japaneseName: 'たべのこし' }])
    expect(out.map((i) => i.japaneseName)).toEqual(['ヒードラナイト', 'たべのこし'])
    expect(applyItemNameOverrides(undefined)).toBeUndefined()
  })

  it('every override is a mega stone slug with a katakana name ending in ナイト (plus Ｘ／Ｙ)', () => {
    for (const [slug, name] of Object.entries(ITEM_JAPANESE_NAME_OVERRIDES)) {
      expect(slug).toMatch(/^[a-z]+(-[xy])?$/)
      expect(name).toMatch(/^[ァ-ヶー]+ナイト[ＸＹ]?$/)
    }
  })

  it('display fallbacks resolve meta labels for items missing from the catalogue', () => {
    const map = buildItemLookupMap([{ name: 'leftovers', displayName: 'Leftovers', japaneseName: 'たべのこし' }])
    expect(itemFromMetaLabel('Assault Vest', map).japaneseName).toBe('とつげきチョッキ')
    expect(itemFromMetaLabel('choice-specs', map).chineseName).toBe('講究眼鏡')
    expect(itemFromMetaLabel('Garchompite Z', map).japaneseName).toBe('ガブリアスナイトＺ')
    expect(itemFromMetaLabel('Leftovers', map).japaneseName).toBe('たべのこし')
    expect(itemFromMetaLabel('not-an-item', map)).toBeNull()
  })

  it('catalogue data wins over a fallback with the same slug', () => {
    const fromBackend = { name: 'assault-vest', displayName: 'Assault Vest', japaneseName: 'とつげきチョッキ', effect: 'from backend' }
    expect(itemFromMetaLabel('Assault Vest', buildItemLookupMap([fromBackend]))).toBe(fromBackend)
  })

  it('every fallback has a slug and names in all three languages', () => {
    for (const item of ITEM_DISPLAY_FALLBACKS) {
      expect(item.name).toMatch(/^[a-z]+(-[a-z]+)*$/)
      expect(item.displayName && item.japaneseName && item.chineseName).toBeTruthy()
    }
    expect(new Set(ITEM_DISPLAY_FALLBACKS.map((i) => i.name)).size).toBe(ITEM_DISPLAY_FALLBACKS.length)
  })
})
