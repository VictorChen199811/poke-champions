import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import data from '../../data/chips.json'
import products from '../../data/products.json'
import { ENERGY_TYPES, CONVEX_TYPES, CONCAVE_TYPES } from '../../engine/engine.js'
import { resolveChips, countType, comboCount, typeTotals, CHIP_PRODUCT_IDS, CHIP_ENTRIES, DOUBLE_CHIPS, isRealDoubleChip, findDoubleChip } from '../chips.js'
import { autoDice } from '../ai.js'
import { playablePokemon, MOVES_PER_BATTLE } from '../../engine/index.js'

const byId = new Map(products.products.map((p) => [p.id, p]))
const contentCount = (p, item) => p.contents.filter((c) => c.item === item).reduce((n, c) => n + c.count, 0)

describe('晶片構成資料', () => {
  it('每款的片數和官方「內容」寫的數量一致，類型也合法', () => {
    expect(CHIP_PRODUCT_IDS.length).toBeGreaterThanOrEqual(15)
    for (const id of CHIP_PRODUCT_IDS) {
      const product = byId.get(id)
      expect(product, `${id} 不在商品清單裡`).toBeTruthy()
      const chips = resolveChips(id)
      // 改裝晶片的總片數
      expect(chips.double.length + chips.single.length, `${id} 晶片片數`).toBe(contentCount(product, 'chip'))
      // 每顆能量骰有凸、凹各一個固定面
      const dice = contentCount(product, 'energyDie')
      expect(chips.convex.length, `${id} 凸面`).toBe(dice)
      expect(chips.concave.length, `${id} 凹面`).toBe(dice)
      // 晶片板上單能量與雙能量各佔一半
      expect(chips.double.length, `${id} 單雙各半`).toBe(chips.single.length)
      for (const t of chips.convex) expect(CONVEX_TYPES, `${id} 凸面 ${t}`).toContain(t)
      for (const t of chips.concave) expect(CONCAVE_TYPES, `${id} 凹面 ${t}`).toContain(t)
      for (const t of [...chips.single, ...chips.double.flat()]) expect(ENERGY_TYPES, `${id} ${t}`).toContain(t)
      for (const c of chips.double) expect(c).toHaveLength(2)
      if (chips.photo) expect(existsSync(resolve(process.cwd(), 'public/images/products', chips.photo)), `${chips.photo} 檔案不存在`).toBe(true)
    }
  })

  it('合計的商品等於來源幾款相加，而且來源都確認過才算確認', () => {
    const dx = resolveChips('stdx01')
    const parts = ['st04', 'st05', 'st06'].map((x) => resolveChips(x))
    expect(dx.single.length).toBe(parts.reduce((n, p) => n + p.single.length, 0))
    expect(countType(dx, 'electric').total).toBe(parts.reduce((n, p) => n + countType(p, 'electric').total, 0))
    const all = structuredClone(data.products)
    all.stdx01.verified = true
    // 不依賴資料檔目前的確認狀態：先把來源設成未確認
    for (const x of ['st04', 'st05', 'st06']) all[x].verified = false
    expect(resolveChips('stdx01', all).verified).toBe(false)
    for (const x of ['st04', 'st05', 'st06']) all[x].verified = true
    expect(resolveChips('stdx01', all).verified).toBe(true)
  })

  it('數量算的是能量符號：雙能量兩半同類型算 2', () => {
    const chips = { convex: ['grass'], concave: ['dark'], single: ['grass', 'water'], double: [['grass', 'grass'], ['grass', 'dark'], ['dark', 'dark']] }
    expect(countType(chips, 'grass')).toEqual({ fixed: 1, single: 1, doubleBoth: 1, doubleHalf: 1, total: 5 })
    expect(countType(chips, 'dark')).toEqual({ fixed: 1, single: 0, doubleBoth: 1, doubleHalf: 1, total: 4 })
    expect(comboCount(chips, 'grass', 'dark')).toBe(1)
    expect(comboCount(chips, 'dark', 'grass')).toBe(1)
    expect(comboCount(chips, 'grass', 'grass')).toBe(1)
    expect(typeTotals(chips)[0]).toEqual(['grass', 5])
  })

  it('抄錄結果的主要能量數量（抄錄時逐款核對過的數字，防止之後誤改）', () => {
    const top = (id) => typeTotals(resolveChips(id)).slice(0, 2).map(([t, n]) => `${t}:${n}`).join(' ')
    expect(top('st01')).toBe('grass:16 dark:6')
    expect(top('st04')).toBe('electric:17 steel:4')
    expect(top('st05')).toBe('flying:14 dark:6')
    expect(top('st11')).toBe('water:12 electric:11')
    expect(top('es01')).toBe('grass:29 dark:11')
    expect(top('es02')).toBe('fire:30 electric:10')
    expect(top('es03')).toBe('water:30 fighting:10')
  })
})

describe('探險盒組的逐隻晶片', () => {
  it('每一隻都是盒裡會出的寶可夢，晶片單雙各半、類型合法', () => {
    for (const [id, pack] of Object.entries(data.randomPacks)) {
      const product = byId.get(id)
      expect(product?.category, `${id} 應該是探險盒組`).toBe('explore')
      expect(Object.keys(pack.contents).sort()).toEqual([...product.pokemon].sort())
      for (const c of Object.values(pack.contents)) {
        expect(typeof c.verified, '每一隻各自有確認狀態').toBe('boolean')
        expect(c.double.length).toBe(c.single.length)
        for (const t of [...c.single, ...c.double.flat()]) expect(ENERGY_TYPES).toContain(t)
      }
    }
    expect(CHIP_ENTRIES.filter((e) => e.pokemon).length).toBeGreaterThanOrEqual(6)
  })
})

describe('實際出過的雙能量晶片', () => {
  it('每種組合只列一次，兩半相同的九種都有', () => {
    expect(new Set(DOUBLE_CHIPS.map((c) => c.key)).size).toBe(DOUBLE_CHIPS.length)
    for (const t of ['grass', 'fire', 'water', 'electric', 'steel', 'dark', 'fighting', 'psychic', 'flying']) expect(isRealDoubleChip([t, t]), t).toBe(true)
    expect(findDoubleChip('dark', 'grass')).toEqual(findDoubleChip('grass', 'dark'))
  })
  it('自動配置的能量骰只會用到出過的雙能量晶片', () => {
    for (const p of playablePokemon()) {
      for (let i = 0; i + MOVES_PER_BATTLE <= p.moves.length; i++) {
        const dice = autoDice(p.moves.slice(i, i + MOVES_PER_BATTLE).map((m) => m.id))
        for (const die of dice) for (const chip of die.double) expect(isRealDoubleChip(chip), `${p.id} ${chip}`).toBe(true)
      }
    }
  })
})

describe('資料庫的晶片資料', () => {
  const ok = (body) => async () => ({ status: 200, json: async () => body })

  it('沒有 API 網址或資料庫還沒有資料時沿用打包的版本', async () => {
    const chips = await import('../chips.js')
    expect(await chips.loadRemoteChips({ baseUrl: '' })).toBe(false)
    expect(await chips.loadRemoteChips({ baseUrl: 'https://api.test', fetchImpl: async () => ({ status: 204 }) })).toBe(false)
    expect(await chips.loadRemoteChips({ baseUrl: 'https://api.test', fetchImpl: async () => { throw new Error('offline') } })).toBe(false)
    expect(await chips.loadRemoteChips({ baseUrl: 'https://api.test', fetchImpl: ok({ products: { x: { fixed: {} } } }) })).toBe(false)
    expect(chips.CHIP_SOURCE).toBe('bundled')
  })

  it('讀到資料庫的資料就換掉，匯入端看到的是新的值', async () => {
    const chips = await import('../chips.js')
    const data = (await import('../../data/chips.json')).default
    const doc = structuredClone(data)
    doc.randomPacks.eb99 = { contents: { pikachu: { verified: false, single: ['electric', 'electric'], double: [['electric', 'steel'], ['electric', 'electric']] } } }
    let url = ''
    const fetchImpl = async (u, init) => { url = u; expect(init.headers['X-Api-Key']).toBe('k'); return ok(doc)() }
    expect(await chips.loadRemoteChips({ baseUrl: 'https://api.test/', apiKey: 'k', fetchImpl })).toBe(true)
    expect(url).toBe('https://api.test/api/plakoro/chips')
    expect(chips.CHIP_SOURCE).toBe('remote')
    expect(chips.RANDOM_PACK_IDS).toContain('eb99')
    expect(chips.CHIP_ENTRIES.some((e) => e.id === 'eb99:pikachu')).toBe(true)
    expect(chips.isRealDoubleChip(['steel', 'electric'])).toBe(true)
    chips.applyChipData(data, 'bundled')
  })
})
