import { FALLBACK_IDLE_MS, readTagSession } from './builderSession'

const KEY = 'poke-install-views'
let memory
let revision = 0

// Invalidate pending tag callbacks even if the user opts in again.
export function consentRevision() { return revision }

export function clearInstallSession() {
  revision++
  memory = undefined
  try { localStorage.removeItem(KEY) } catch { /* unavailable */ }
  try { sessionStorage.removeItem(KEY) } catch { /* unavailable */ }
}

export async function recordInstallView(entry, send) {
  const token = revision
  const session = await readTagSession()
  function commit() {
    if (token === revision) markViewed(entry, session, send)
  }
  // Two tabs can receive their first intersection in the same GA session.
  if (session && window.navigator?.locks?.request) {
    try {
      await window.navigator.locks.request(KEY, commit)
      return
    } catch { /* unavailable in some storage contexts */ }
  }
  commit()
}

function markViewed(entry, session, send) {
  const now = Date.now()
  // Keep a recent known session during a transient tag timeout.
  const id = session ?? (now - memory?.at < FALLBACK_IDLE_MS ? memory.session : null)
  let row = memory
  let store
  try {
    store = id ? localStorage : sessionStorage
    const saved = JSON.parse(store.getItem(KEY))
    if (saved?.session === id && Array.isArray(saved.entries) && Number.isFinite(saved.at)) row = saved
  } catch { /* in-memory fallback */ }
  if (row?.session !== id || (!id && now - row.at >= FALLBACK_IDLE_MS)) {
    row = { session: id, entries: [] }
  }
  // The first lookup may have timed out in the previous document of this tab.
  if (session) {
    let fallback = memory
    if (!fallback) {
      try { fallback = JSON.parse(sessionStorage.getItem(KEY)) } catch { /* unavailable */ }
    }
    if (fallback?.session === null && Array.isArray(fallback.entries) &&
        Number.isFinite(fallback.at) && now - fallback.at < FALLBACK_IDLE_MS) {
      row.entries = [...new Set([...row.entries, ...fallback.entries])]
    }
  }
  if (!row.entries.includes(entry)) {
    if (!send()) return
    row.entries.push(entry)
  }
  row.at = now
  memory = row
  try { store?.setItem(KEY, JSON.stringify(row)) } catch { /* in-memory fallback */ }
  if (id) {
    try { sessionStorage.removeItem(KEY) } catch { /* unavailable */ }
  }
}
