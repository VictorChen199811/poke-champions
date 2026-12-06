// 晶片搜尋器的資料：各商品的固定面與晶片構成（chips.json，人工從官方照片抄錄）。
import data from '../data/chips.json'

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

export const CHIP_PRODUCT_IDS = Object.keys(data.products)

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
