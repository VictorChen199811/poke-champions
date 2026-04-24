import { vgcMetaApi } from '../api/vgcMeta'

const DEFAULT_TTL_MS = 120_000
const store = new Map()
const inflight = new Map()

function cacheKey(params) {
  const { format = 'M-A', speciesId = '', compact = false } = params || {}
  return `${format}|${speciesId}|${compact ? '1' : '0'}`
}

function batchCacheKey(payload) {
  const {
    format = 'M-A',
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
  return `batch|${format}|${ids.join(',')}|${topMoves}|${topItems}|${topAbilities}`
}

/**
 * 帶記憶體快取與 in-flight 合併，避免重複打 /api/meta/vgc。
 */
export function useVgcMetaCached(ttlMs = DEFAULT_TTL_MS) {
  async function fetchSnapshot(params) {
    const key = cacheKey(params)
    const now = Date.now()
    const hit = store.get(key)
    if (hit && now - hit.ts < ttlMs) {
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

  function invalidatePrefix(format) {
    const prefix = `${format || 'M-A'}|`
    const batchPart = `|${format || 'M-A'}|`
    for (const k of store.keys()) {
      if (k.startsWith(prefix) || k.includes(batchPart)) store.delete(k)
    }
  }

  return { fetchSnapshot, fetchSpeciesBatch, invalidatePrefix }
}
