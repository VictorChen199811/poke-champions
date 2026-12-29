// The tag owns the session boundary. Never add its ID to an event or read
// cookies. Persist just one consented cohort across tabs, with a tab-only
// fallback if the tag is unavailable.
export const BUILDER_SESSION = 'poke-builder-journey'
export const FALLBACK_IDLE_MS = 30 * 60 * 1000

export function clearBuilderSession() {
  try { localStorage.removeItem(BUILDER_SESSION) } catch { /* storage blocked */ }
  try { sessionStorage.removeItem(BUILDER_SESSION) } catch { /* storage blocked */ }
}

export function readTagSession() {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), 1000)
    function finish(value) {
      clearTimeout(timer)
      const id = Number(value)
      resolve(Number.isSafeInteger(id) && id > 0 ? id : null)
    }
    try {
      window.gtag('get', 'G-MN3EEBL4Y1', 'session_id', finish)
    } catch { finish(null) }
  })
}

export function loadCohort(session) {
  try {
    const store = session ? localStorage : sessionStorage
    const row = JSON.parse(store.getItem(BUILDER_SESSION))
    if (row?.session !== session || !['empty', 'partial', 'full'].includes(row.group) ||
        typeof row.completed !== 'boolean' || !Number.isFinite(row.at)) return null
    if (!session && Date.now() - row.at >= FALLBACK_IDLE_MS) return null
    return row
  } catch { return null }
}

export function saveCohort(session, group, completed) {
  try {
    const store = session ? localStorage : sessionStorage
    store.setItem(BUILDER_SESSION, JSON.stringify({ session, group, completed, at: Date.now() }))
  } catch { /* memory only */ }
}
