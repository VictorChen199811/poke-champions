import { vgcMetaApi, isOpggMetaSource, normalizeBattleMode, DEFAULT_BATTLE_MODE } from '../api/vgcMeta'

const DEFAULT_TTL_MS = 120_000
const store = new Map()
const inflight = new Map()

function cacheKey(params) {
  if (isOpggMetaSource()) {
    const { battleMode = DEFAULT_BATTLE_MODE, speciesId = '', compact = false } = params || {}
    return `opgg|${normalizeBattleMode(battleMode)}|${speciesId}|${compact ? '1' : '0'}`
  }
  const { format = import.meta.env.VITE_VGC_META_FORMAT || 'M-D', speciesId = '', compact = false } = params || {}
  return `${format}|${speciesId}|${compact ? '1' : '0'}`
}

function batchCacheKey(payload) {
  const {
    format = import.meta.env.VITE_VGC_META_FORMAT || 'M-D',
    battleMode = DEFAULT_BATTLE_MODE,
    speciesIds = [],
    topMoves = 4,
    topItems = 4,
    topAbilities = 3,
  } = payload || {}
  const ids = Array.isArray(speciesIds)
    ? speciesIds
      .map((x) => String(x || '').trim())
      .filter(Boolean)
      .map((x) => x.toLowerCase())
      .sort()
    : []
  if (isOpggMetaSource()) {
    return `batch|opgg|${normalizeBattleMode(battleMode)}|${ids.join(',')}|${topMoves}|${topItems}|${topAbilities}`
  }
  return `batch|${format}|${ids.join(',')}|${topMoves}|${topItems}|${topAbilities}`
}

/**
 * 帶記憶體快取與 in-flight 合併，避免重複打 meta API。
 */
export function useVgcMetaCached(ttlMs = DEFAULT_TTL_MS) {
  async function fetchSnapshot(params, { refresh = false } = {}) {
    const key = cacheKey(params)
    const now = Date.now()
    const hit = store.get(key)
    if (!refresh && hit && now - hit.ts < ttlMs) {
      return hit.data
    }
    if (inflight.has(key)) {
      return inflight.get(key)
    }
    const p = vgcMetaApi
      .getSnapshot(params)
      .then((res) => {
        const data = res.data
        store.set(key, { ts: Date.now(), data })
        return data
      })
      .finally(() => {
        inflight.delete(key)
      })
    inflight.set(key, p)
    return p
  }

  async function fetchSpeciesBatch(payload) {
    const key = batchCacheKey(payload)
    const now = Date.now()
    const hit = store.get(key)
    if (hit && now - hit.ts < ttlMs) {
      return hit.data
    }
    if (inflight.has(key)) {
      return inflight.get(key)
    }
    const p = vgcMetaApi
      .getSpeciesBatch(payload)
      .then((res) => {
        const data = res.data
        store.set(key, { ts: Date.now(), data })
        return data
      })
      .finally(() => {
        inflight.delete(key)
      })
    inflight.set(key, p)
    return p
  }

  function invalidatePrefix(formatOrMode) {
    const token = String(formatOrMode || '')
    for (const k of store.keys()) {
      if (k.includes(`|${token}|`) || k.startsWith(`${token}|`) || k.includes(`opgg|${token}|`)) {
        store.delete(k)
      }
    }
  }

  return { fetchSnapshot, fetchSpeciesBatch, invalidatePrefix }
}
