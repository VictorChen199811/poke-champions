import { itemRosterApi } from '../api/itemRoster'
import { localizedName } from './localizedName'
import { moveNameToSlug, metaStringLookupKeys } from './moveCatalog'
import { ITEM_DISPLAY_FALLBACKS } from '../data/itemNameOverrides'

let cachedCatalog = null
let inflight = null

export async function getItemCatalog() {
  if (cachedCatalog) return cachedCatalog
  if (inflight) return inflight
  inflight = itemRosterApi
    .getItems()
    .then((res) => {
      cachedCatalog = res.data
      inflight = null
      return cachedCatalog
    })
    .catch((e) => {
      inflight = null
      throw e
    })
  return inflight
}

/**
 * @param {unknown[]} catalog 持有物圖鑑陣列（HeldItem DTO）
 * @returns {Map<string, object>} key 為小寫 slug
 */
export function buildItemLookupMap(catalog) {
  const map = new Map()
  if (!Array.isArray(catalog)) return map
  // 圖鑑裡沒有的道具排在最後：同一個代碼圖鑑有資料時，下面的 map.has 會保留圖鑑的那一筆
  for (const it of [...catalog, ...ITEM_DISPLAY_FALLBACKS]) {
    if (!it?.name) continue
    const keys = new Set()
    const nameLc = String(it.name).toLowerCase()
    keys.add(nameLc)
    keys.add(moveNameToSlug(it.displayName))
    keys.add(moveNameToSlug(it.name))
    keys.add(nameLc.replace(/-/g, '').replace(/_/g, ''))
    for (const k of keys) {
      if (!k || k.length < 2) continue
      if (!map.has(k)) map.set(k, it)
    }
  }
  return map
}

export async function getItemLookupMap() {
  const catalog = await getItemCatalog()
  return buildItemLookupMap(Array.isArray(catalog) ? catalog : [])
}

export function itemFromMetaLabel(itemLabel, lookupMap) {
  const raw = (itemLabel || '').trim()
  if (!raw || !lookupMap || lookupMap.size === 0) return null
  for (const k of metaStringLookupKeys(raw)) {
    const hit = lookupMap.get(k)
    if (hit) return hit
  }
  return null
}

/**
 * @param {string} itemLabel Limitless 聚合內的道具字串（slug、英文品名或 NONE）
 * @param {Map<string, object>|null|undefined} lookupMap
 */
export function localizedItemLabelFromMeta(itemLabel, lookupMap) {
  const raw = (itemLabel || '').trim()
  if (!raw) return ''
  const item = itemFromMetaLabel(raw, lookupMap)
  return item ? localizedName(item) : ''
}
