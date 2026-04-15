import { moveRosterApi } from '../api/moveRoster'
import { localizedName } from './localizedName'

let cachedCatalog = null
let inflight = null

export async function getMoveCatalog() {
  if (cachedCatalog) return cachedCatalog
  if (inflight) return inflight
  inflight = moveRosterApi
    .getMoves()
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

export function mergeMoveChineseFromCatalog(moves, catalog) {
  if (!moves?.length) return moves || []
  if (!catalog?.length) return moves
  const byName = new Map(catalog.map((m) => [m.name, m]))
  return moves.map((m) => {
    const full = byName.get(m.name)
    if (!full) return m
    return {
      ...m,
      chineseName: m.chineseName || full.chineseName,
      chineseDescription: m.chineseDescription || full.chineseDescription,
    }
  })
}

/**
 * 與後端 MoveSyncService.toSlug 一致，用於對照 Limitless／聚合內的招式字串與圖鑑 `name`。
 */
export function moveNameToSlug(displayName) {
  if (displayName == null || displayName === '') return ''
  return String(displayName)
    .toLowerCase()
    .replace(/[''\u2019\u2018]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * 聚合／Limitless 可能傳 slug、英文品名、底線或連字號差異；查表時依序嘗試這些鍵。
 * @param {string} raw
 * @returns {string[]}
 */
export function metaStringLookupKeys(raw) {
  const t = String(raw || '').trim()
  if (!t) return []
  const lower = t.toLowerCase()
  const hyphenFromUnderscore = lower.replace(/_/g, '-')
  const s0 = moveNameToSlug(t)
  const s1 = moveNameToSlug(hyphenFromUnderscore)
  const flat = lower.replace(/-/g, '').replace(/_/g, '')
  const out = []
  const push = (k) => {
    if (k && k.length >= 2 && !out.includes(k)) out.push(k)
  }
  push(lower)
  push(hyphenFromUnderscore)
  push(s0)
  push(s1)
  push(flat)
  return out
}

/**
 * @param {unknown[]} catalog move roster 陣列
 * @returns {Map<string, object>} key 為小寫 slug
 */
export function buildMoveLookupMap(catalog) {
  const map = new Map()
  if (!Array.isArray(catalog)) return map
  for (const m of catalog) {
    if (!m?.name) continue
    const keys = new Set()
    const nameLc = String(m.name).toLowerCase()
    keys.add(nameLc)
    keys.add(moveNameToSlug(m.displayName))
    keys.add(moveNameToSlug(m.name))
    keys.add(nameLc.replace(/-/g, '').replace(/_/g, ''))
    for (const k of keys) {
      if (!k || k.length < 2) continue
      if (!map.has(k)) map.set(k, m)
    }
  }
  return map
}

export async function getMoveLookupMap() {
  const catalog = await getMoveCatalog()
  return buildMoveLookupMap(Array.isArray(catalog) ? catalog : [])
}

/**
 * @param {string} moveName Limitless 聚合內的招式字串（slug 或英文顯示名）
 * @param {Map<string, object>|null|undefined} lookupMap buildMoveLookupMap 結果
 */
export function localizedMoveLabelFromMeta(moveName, lookupMap) {
  const raw = (moveName || '').trim()
  if (!raw) return ''
  if (!lookupMap || lookupMap.size === 0) return ''
  for (const k of metaStringLookupKeys(raw)) {
    const hit = lookupMap.get(k)
    if (hit) return localizedName(hit)
  }
  return ''
}
