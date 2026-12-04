/**
 * 名冊這類「很少變動、很多頁面共用」的 GET 請求的記憶體快取。
 *
 * - 有效期限內重複呼叫直接回傳，不再打 API（切回圖鑑不再出現載入中）
 * - 同時發出的相同請求合併成一次（例如列表頁與詳細頁同時要名冊）
 * - 失敗不寫入快取，下次呼叫會重試
 * - 每次回傳的 data 都是獨立副本，呼叫端就地修改（sort、改欄位）也不會汙染快取
 * - 任何成功的寫入請求（POST／PUT／PATCH／DELETE）會清空快取，見 client.js
 */

const DEFAULT_TTL_MS = 10 * 60 * 1000

const store = new Map()
const inflight = new Map()

function cloneData(data) {
  if (data == null || typeof data !== 'object') return data
  if (typeof structuredClone === 'function') return structuredClone(data)
  return JSON.parse(JSON.stringify(data))
}

function toResponse(entry) {
  return { data: cloneData(entry.data), status: entry.status, headers: entry.headers, cached: true }
}

export function cachedRequest(key, request, ttlMs = DEFAULT_TTL_MS) {
  const hit = store.get(key)
  if (hit && Date.now() - hit.ts < ttlMs) {
    return Promise.resolve(toResponse(hit))
  }

  let pending = inflight.get(key)
  if (!pending) {
    pending = request()
      .then((res) => {
        const entry = { ts: Date.now(), data: res.data, status: res.status, headers: res.headers }
        store.set(key, entry)
        return entry
      })
      .finally(() => {
        inflight.delete(key)
      })
    inflight.set(key, pending)
  }
  return pending.then(toResponse)
}

export function clearApiCache() {
  store.clear()
}

/** 給 axios response interceptor 用：成功的寫入請求後清空快取 */
export function invalidateCacheOnWrite(res) {
  const method = String(res?.config?.method || 'get').toLowerCase()
  if (method !== 'get' && method !== 'head' && method !== 'options') clearApiCache()
  return res
}
