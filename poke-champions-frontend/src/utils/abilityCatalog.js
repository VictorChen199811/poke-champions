import { abilityRosterApi } from '../api/abilityRoster'
import { localizedName } from './localizedName'
import { moveNameToSlug, metaStringLookupKeys } from './moveCatalog'

let cachedCatalog = null
let inflight = null

export async function getAbilityCatalog() {
  if (cachedCatalog) return cachedCatalog
  if (inflight) return inflight
  inflight = abilityRosterApi
    .getAbilities()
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
 * @param {unknown[]} catalog ability roster array
 * @returns {Map<string, object>}
 */
export function buildAbilityLookupMap(catalog) {
  const map = new Map()
  if (!Array.isArray(catalog)) return map
  for (const a of catalog) {
    if (!a?.name) continue
    const keys = new Set()
    const nameLc = String(a.name).toLowerCase()
    keys.add(nameLc)
    keys.add(moveNameToSlug(a.displayName))
    keys.add(moveNameToSlug(a.name))
    keys.add(nameLc.replace(/-/g, '').replace(/_/g, ''))
    if (a.displayName) keys.add(String(a.displayName).toLowerCase())
    for (const k of keys) {
      if (!k || k.length < 2) continue
      if (!map.has(k)) map.set(k, a)
    }
  }
  return map
}

export async function getAbilityLookupMap() {
  const catalog = await getAbilityCatalog()
  return buildAbilityLookupMap(Array.isArray(catalog) ? catalog : [])
}

/**
 * @param {string} abilityName English ability name or slug from decklist
 * @param {Map<string, object>|null|undefined} lookupMap
 */
export function localizedAbilityLabelFromMeta(abilityName, lookupMap) {
  const raw = (abilityName || '').trim()
  if (!raw) return ''
  if (!lookupMap || lookupMap.size === 0) return raw
  for (const k of metaStringLookupKeys(raw)) {
    const hit = lookupMap.get(k)
    if (hit) return localizedName(hit) || raw
  }
  return raw
}
