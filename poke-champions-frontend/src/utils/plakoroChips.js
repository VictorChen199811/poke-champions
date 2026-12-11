// 後台「PLAKORO 晶片構成」頁的資料處理（不碰畫面與網路，方便測試）。
// 資料檔是 plakoro-battle/src/data/chips.json；後台只負責產生新的檔案內容，
// 存回網站要經過 GitHub（貼上後開 PR，合併即上線）。

export const ENERGY_TYPES = ['grass', 'fire', 'water', 'electric', 'psychic', 'fighting', 'dark', 'steel', 'flying']
/** 能量骰固定面：凸面只能是草火水雷鋼，凹面只能是惡鬥超空（和 plakoro-battle 的引擎一致） */
export const CONVEX_TYPES = ['grass', 'fire', 'water', 'electric', 'steel']
export const CONCAVE_TYPES = ['dark', 'fighting', 'psychic', 'flying']

export const TYPE_LABELS = {
  grass: '草', fire: '火', water: '水', electric: '雷', psychic: '超',
  fighting: '鬥', dark: '惡', steel: '鋼', flying: '空',
}
/** 取自 plakoro-battle 的能量圖示底色 */
export const TYPE_COLORS = {
  grass: '#1fac48', fire: '#e72148', water: '#0077c5', electric: '#fbc200', psychic: '#ce3a90',
  fighting: '#ee7300', dark: '#007d97', steel: '#8a8fa7', flying: '#49bdea',
}

export const GITHUB_EDIT_URL =
  'https://github.com/VictorChen199811/poke-champions/edit/main/plakoro-battle/src/data/chips.json'

const countOf = (product, item) =>
  (product.contents ?? []).filter((c) => c.item === item).reduce((n, c) => n + (c.count || 0), 0)

/**
 * 缺資料的商品要先放一份空白的格子，讓後台逐格填。
 * 一般商品：固定面依能量骰數量（凸凹各一排），晶片一半雙能量、一半單能量。
 * 探險盒組：盒內每一隻各一筆，各 2 片雙能量、2 片單能量（同 eb01）。
 * 填寫前的格子是 null，全部填完才能匯出。
 */
export function blankEntries(product) {
  const chipCount = countOf(product, 'chip')
  const half = Math.floor(chipCount / 2)
  if (product.category === 'explore') {
    const per = half || 2 // 每盒 4 片：雙能量、單能量各一半
    return {
      kind: 'pack',
      contents: Object.fromEntries((product.pokemon ?? []).map((pokemon) => [pokemon, {
        verified: false,
        single: Array(per).fill(null),
        double: Array.from({ length: per }, () => [null, null]),
      }])),
    }
  }
  const dice = countOf(product, 'energyDie')
  return {
    kind: 'product',
    entry: {
      verified: false,
      fixed: { convex: Array(dice).fill(null), concave: Array(dice).fill(null) },
      double: Array.from({ length: half }, () => [null, null]),
      single: Array(chipCount - half).fill(null),
    },
  }
}

/** 把缺資料的商品補上空白格子，回傳新的草稿（不改動傳入的資料） */
export function withMissingProducts(chips, products) {
  const draft = structuredClone(chips)
  draft.randomPacks ??= {}
  const added = []
  for (const p of products) {
    if (p.category === 'goods' || draft.products[p.id] || draft.randomPacks[p.id]) continue
    const blank = blankEntries(p)
    if (blank.kind === 'pack') {
      if (!Object.keys(blank.contents).length) continue
      draft.randomPacks[p.id] = { contents: blank.contents }
    } else {
      draft.products[p.id] = blank.entry
    }
    added.push(p.id)
  }
  return { draft, added }
}

/** 草稿裡每一筆可以確認的資料：一般商品一筆，探險盒組每隻一筆（代號「商品:寶可夢」） */
export function listEntries(draft) {
  return [
    ...Object.entries(draft.products).map(([id, entry]) => ({ key: id, productId: id, pokemon: null, entry })),
    ...Object.entries(draft.randomPacks ?? {}).flatMap(([productId, pack]) =>
      Object.entries(pack.contents).map(([pokemon, entry]) => ({ key: `${productId}:${pokemon}`, productId, pokemon, entry }))),
  ]
}

/** 這一筆還有幾格沒填 */
export function emptyCells(entry) {
  if (entry.sameAs) return 0
  const cells = [
    ...(entry.fixed?.convex ?? []), ...(entry.fixed?.concave ?? []),
    ...(entry.single ?? []), ...(entry.double ?? []).flat(),
  ]
  return cells.filter((c) => !ENERGY_TYPES.includes(c)).length
}

/** 各能量的總片數（雙能量晶片兩半各算一次），依片數由多到少 */
export function typeTotals(entry) {
  const counts = new Map()
  for (const t of [...(entry.single ?? []), ...(entry.double ?? []).flat()]) {
    if (ENERGY_TYPES.includes(t)) counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1] || ENERGY_TYPES.indexOf(a[0]) - ENERGY_TYPES.indexOf(b[0]))
}

const isTypeList = (x, allowed = ENERGY_TYPES) => Array.isArray(x) && x.every((t) => allowed.includes(t))

/** 和 plakoro-battle/vite.config.js 的 validChipData 同樣的檢查，另外要求固定面符合凸凹規則；回傳問題清單 */
export function validateChips(data) {
  const problems = []
  if (!data || typeof data.note !== 'string' || typeof data.products !== 'object') return ['檔案格式不正確']
  for (const [id, p] of Object.entries(data.products)) {
    if (typeof p.verified !== 'boolean') problems.push(`${id}：缺 verified`)
    if (p.sameAs) {
      if (!Array.isArray(p.sameAs) || !p.sameAs.every((x) => x in data.products)) problems.push(`${id}：sameAs 指到不存在的商品`)
      continue
    }
    if (emptyCells(p)) problems.push(`${id}：還有 ${emptyCells(p)} 格沒填`)
    else if (!p.fixed || !isTypeList(p.fixed.convex, CONVEX_TYPES) || !isTypeList(p.fixed.concave, CONCAVE_TYPES)) problems.push(`${id}：固定面的能量不符合凸凹面規則`)
    else if (!isTypeList(p.single) || !Array.isArray(p.double) || !p.double.every((c) => isTypeList(c) && c.length === 2)) problems.push(`${id}：晶片格式不正確`)
  }
  for (const [id, pack] of Object.entries(data.randomPacks ?? {})) {
    for (const [pokemon, c] of Object.entries(pack.contents ?? {})) {
      const key = `${id}:${pokemon}`
      if (typeof c.verified !== 'boolean') problems.push(`${key}：缺 verified`)
      if (emptyCells(c)) problems.push(`${key}：還有 ${emptyCells(c)} 格沒填`)
      else if (!isTypeList(c.single) || !Array.isArray(c.double) || !c.double.every((x) => isTypeList(x) && x.length === 2)) problems.push(`${key}：晶片格式不正確`)
    }
  }
  return problems
}

/** 和本機確認頁寫回檔案時同樣的格式（縮排 1、結尾換行），PR 的 diff 才只會出現改到的地方 */
export function serializeChips(data) {
  return JSON.stringify(data, null, 1) + '\n'
}

/** 和原始資料比較，列出有改動的代號 */
export function changedKeys(original, draft) {
  const before = new Map(listEntries(original).map((x) => [x.key, JSON.stringify(x.entry)]))
  return listEntries(draft).filter((x) => before.get(x.key) !== JSON.stringify(x.entry)).map((x) => x.key)
}
