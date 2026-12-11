// 晶片搜尋器的資料：各商品的固定面與晶片構成（人工從官方照片抄錄）。
// 資料存在主站後端的資料庫，由後台維護；網站打包的 chips.json 是備援：
// 開網頁時 main.js 先呼叫 loadRemoteChips() 換成資料庫的版本，讀不到就沿用打包的版本。
// 下面的 CHIP_ENTRIES 等是 `export let`，換資料後匯入端讀到的就是新的值（ES 模組的即時繫結）。
import bundled from '../data/chips.json'

let data = bundled

/** 取得一款商品的晶片構成；「sameAs」的商品（例如 DX 啟程套組）是其他幾款的合計 */
export function resolveChips(id, all = data.products) {
  const entry = all[id]
  if (!entry) return null
  if (!entry.sameAs) {
    return { verified: !!entry.verified, photo: entry.photo, sameAs: null, convex: entry.fixed.convex, concave: entry.fixed.concave, double: entry.double, single: entry.single }
  }
  const parts = entry.sameAs.map((x) => resolveChips(x, all)).filter(Boolean)
  return {
    // 合計的商品要自己和來源都確認過才算確認
    verified: !!entry.verified && parts.every((p) => p.verified),
    photo: null,
    sameAs: entry.sameAs,
    convex: parts.flatMap((p) => p.convex),
    concave: parts.flatMap((p) => p.concave),
    double: parts.flatMap((p) => p.double),
    single: parts.flatMap((p) => p.single),
  }
}

const pairKey = (a, b) => [a, b].sort().join('+')

export let CHIP_PRODUCT_IDS = []
/**
 * 晶片搜尋器要列出的每一筆：一般商品一款一筆；探險盒組是盒內隨機一隻寶可夢，
 * 所以每一隻各一筆（pokemon 有值），內容是抽到那一隻時附的晶片，沒有固定面。
 */
export let CHIP_ENTRIES = []
/** 有逐隻晶片資料的隨機盒 */
export let RANDOM_PACK_IDS = []
/**
 * 實際出過的雙能量晶片（不分左右，每種組合一筆，照出現的片數由多到少）。
 * 對戰配置只能從這裡面選：沒出過的組合在實體上不存在。
 */
export let DOUBLE_CHIPS = []
let doubleByKey = new Map()

function build() {
  CHIP_PRODUCT_IDS = Object.keys(data.products)
  CHIP_ENTRIES = [
    ...CHIP_PRODUCT_IDS.map((id) => ({ id, productId: id, pokemon: null, chips: resolveChips(id) })),
    ...Object.entries(data.randomPacks ?? {}).flatMap(([productId, pack]) =>
      Object.entries(pack.contents).map(([pokemon, c]) => ({
        id: `${productId}:${pokemon}`,
        productId,
        pokemon,
        chips: { verified: !!c.verified, photo: null, sameAs: null, convex: [], concave: [], double: c.double, single: c.single },
      }))),
  ]
  RANDOM_PACK_IDS = Object.keys(data.randomPacks ?? {})
  const seen = new Map()
  for (const e of CHIP_ENTRIES) {
    if (e.chips.sameAs) continue // 合計的商品不重複算
    for (const [a, b] of e.chips.double) {
      const key = pairKey(a, b)
      if (!seen.has(key)) seen.set(key, { key, pair: [a, b], count: 0 })
      seen.get(key).count += 1
    }
  }
  // 兩半相同的排前面，其次照片數
  DOUBLE_CHIPS = [...seen.values()].sort((x, y) => (y.pair[0] === y.pair[1]) - (x.pair[0] === x.pair[1]) || y.count - x.count)
  doubleByKey = new Map(DOUBLE_CHIPS.map((c) => [c.key, c]))
}
build()

/** 目前用的是哪一份資料：'bundled'（網站打包）或 'remote'（資料庫） */
export let CHIP_SOURCE = 'bundled'

/** 粗略檢查資料庫回傳的形狀，格式不對就不換，避免整站壞掉 */
export function isChipData(doc) {
  if (!doc || typeof doc.products !== 'object' || !Object.keys(doc.products).length) return false
  const list = (x) => Array.isArray(x) && x.every((t) => typeof t === 'string')
  const chipsOk = (c) => list(c.single) && Array.isArray(c.double) && c.double.every((d) => list(d) && d.length === 2)
  return Object.values(doc.products).every((p) => p && (Array.isArray(p.sameAs) || (p.fixed && list(p.fixed.convex) && list(p.fixed.concave) && chipsOk(p))))
    && Object.values(doc.randomPacks ?? {}).every((pack) => pack && Object.values(pack.contents ?? {}).every((c) => c && chipsOk(c)))
}

/** 換成另一份晶片資料（格式不對時回傳 false，維持原本的資料） */
export function applyChipData(doc, source = 'remote') {
  if (!isChipData(doc)) return false
  data = doc
  CHIP_SOURCE = source
  build()
  return true
}

/**
 * 從主站後端讀資料庫裡的晶片資料。沒有設定 API 網址（本機開發）、逾時、資料庫還沒有資料（204）
 * 或格式不對時，都沿用打包的版本。不會丟出錯誤。
 */
export async function loadRemoteChips({ baseUrl = import.meta.env.VITE_API_BASE_URL, apiKey = import.meta.env.VITE_API_KEY, timeoutMs = 2500, fetchImpl = globalThis.fetch } = {}) {
  if (!baseUrl || !fetchImpl) return false
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = setTimeout(() => controller?.abort(), timeoutMs)
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api/plakoro/chips`, {
      headers: apiKey ? { 'X-Api-Key': apiKey } : {},
      signal: controller?.signal,
    })
    if (res.status !== 200) return false
    return applyChipData(await res.json())
  } catch (e) {
    console.warn('晶片資料改用網站打包的版本', e)
    return false
  } finally {
    clearTimeout(timer)
  }
}

export const doubleChipKey = (chip) => pairKey(chip[0], chip[1])
export const isRealDoubleChip = (chip) => Array.isArray(chip) && chip.length === 2 && doubleByKey.has(pairKey(chip[0], chip[1]))
/** 找出同時帶有 a、b 的雙能量晶片（照資料裡的左右順序），沒有這種組合回傳 null */
export const findDoubleChip = (a, b) => {
  const hit = doubleByKey.get(pairKey(a, b))
  return hit ? [...hit.pair] : null
}

/**
 * 某個能量類型在一款商品裡的數量。
 * total 算的是能量符號的個數：雙能量晶片兩半都是該類型算 2，只有一半算 1。
 */
export function countType(chips, type) {
  const fixed = [...chips.convex, ...chips.concave].filter((t) => t === type).length
  const single = chips.single.filter((t) => t === type).length
  const doubleBoth = chips.double.filter((c) => c[0] === type && c[1] === type).length
  const doubleHalf = chips.double.filter((c) => (c[0] === type) !== (c[1] === type)).length
  return { fixed, single, doubleBoth, doubleHalf, total: fixed + single + doubleBoth * 2 + doubleHalf }
}

/** 同時帶有 a、b 兩種能量的雙能量晶片片數（a 等於 b 時就是兩半同類型的片數） */
export function comboCount(chips, a, b) {
  return chips.double.filter((c) => (c[0] === a && c[1] === b) || (c[0] === b && c[1] === a)).length
}

/** 每種能量的總數，由多到少 */
export function typeTotals(chips) {
  const tally = {}
  for (const t of [...chips.convex, ...chips.concave, ...chips.single, ...chips.double.flat()]) tally[t] = (tally[t] || 0) + 1
  return Object.entries(tally).sort((x, y) => y[1] - x[1])
}
