import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { plannerApi } from '../api/plannerApi'
import { goalKey, mergePlanner, newId, signature, validBook } from '../utils/plannerBook'
import { useAuth } from './useAuth'

const key = 'poke-champions:planner:v1'
const empty = { rivals: [], goals: [] }
const localError = ref(false)
function readLocal() {
  try {
    const parsed = JSON.parse(localStorage.getItem(key)) ?? empty
    if (!validBook(parsed)) throw new Error('invalid')
    localError.value = false
    return parsed
  } catch {
    localError.value = true
    return empty
  }
}

const local = shallowRef(readLocal())
const { user, loading } = useAuth()
const uid = computed(() => user.value?.uid || '')
const book = shallowRef(empty)
const error = ref('')
const busy = ref(false)
const revision = ref(-1)
const syncedAt = ref(0)
const ready = computed(() => !loading.value && (!uid.value || revision.value >= 0))
const locked = computed(() => busy.value || !ready.value || (!uid.value && localError.value))
const preview = computed(() => uid.value && ready.value && !localError.value ? mergePlanner(book.value, local.value) : null)
let api
let session = 0
let pending

function report(e) {
  const code = e.response?.status
  if (e.message === 'account' || code === 401) return 'log.sessionError'
  if (code === 400 || code === 413) return 'plannerSync.invalid'
  if (code === 409) return 'plannerSync.conflict'
  return 'plannerSync.unavailable'
}

async function pull(epoch) {
  const snapshot = await api.read(revision.value)
  if (epoch !== session) return
  if (snapshot !== null) {
    if (!Number.isSafeInteger(snapshot?.revision) || snapshot.revision < 0 || !validBook(snapshot.book)) throw new Error('response')
    revision.value = snapshot.revision
    book.value = snapshot.book
  } else if (revision.value < 0) throw new Error('response')
  syncedAt.value = Date.now()
}

function refresh(automatic = false) {
  if (!api || busy.value) return pending
  const epoch = session
  busy.value = true
  pending = pull(epoch).then(() => {
    if (epoch === session && (!automatic || error.value === 'plannerSync.unavailable')) error.value = ''
  }).catch(e => {
    if (epoch === session) error.value = report(e)
  }).finally(() => {
    if (epoch === session) busy.value = false
  })
  return pending
}

// A delayed read, write or token refresh from a previous account must not
// repopulate the newly selected account or the device library.
watch([uid, loading], () => {
  session++
  pending = undefined
  error.value = ''
  busy.value = false
  revision.value = -1
  syncedAt.value = 0
  book.value = loading.value || uid.value ? empty : local.value
  api = !loading.value && uid.value ? plannerApi(uid.value) : null
  if (api) refresh()
}, { immediate: true, flush: 'sync' })

async function whenReady() {
  await pending
  return ready.value
}

async function write(data) {
  if (locked.value) return false
  // Vue objects may continue to be edited while the request is in flight.
  const next = JSON.parse(JSON.stringify(data))
  error.value = ''
  if (!api) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      local.value = book.value = next
      return true
    } catch {
      error.value = 'planner.error'
      return false
    }
  }

  const epoch = session
  busy.value = true
  try {
    const result = await api.save(revision.value, next)
    if (epoch !== session) return false
    if (result?.revision !== revision.value + 1) throw new Error('response')
    revision.value = result.revision
    book.value = next
    syncedAt.value = Date.now()
    return true
  } catch (e) {
    if (epoch !== session) return false
    error.value = report(e)
    if (e.response?.status === 409) {
      // Do not replay a stale delete or rename. Show the latest state for review.
      try { await pull(epoch) } catch (failure) {
        if (epoch === session) error.value = report(failure)
      }
    }
    return false
  } finally {
    if (epoch === session) busy.value = false
  }
}

async function importLocal(plan) {
  if (!api || !plan || plan !== preview.value || !(plan.counts.goals || plan.counts.rivals)) return false
  return write(plan.book)
}

async function save(build, name, goal) {
  if (locked.value) return null
  const { rivals, goals } = book.value
  const buildKey = signature(build)
  const found = rivals.find(r => signature(r.build) === buildKey)
  const rival = found || { id: newId(), build, name }
  const next = { rivals: found ? rivals : [rival, ...rivals], goals }
  if (goal) {
    const row = { ...goal, rival: rival.id, id: newId() }
    const match = goalKey(row)
    if (!goals.some(g => goalKey(g) === match)) next.goals = [row, ...goals]
  }
  return await write(next) ? rival.id : null
}

function rename(id, name) {
  const rivals = book.value.rivals.map(r => r.id === id ? { ...r, name: name.trim() } : r)
  return write({ ...book.value, rivals })
}

function remove(id) {
  return write({
    rivals: book.value.rivals.filter(r => r.id !== id),
    goals: book.value.goals.filter(g => g.id !== id && g.rival !== id),
  })
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key && e.key !== key) return
    local.value = readLocal()
    if (!uid.value && !loading.value) book.value = local.value
  })
}

let subscribers = 0
function checkVisible() {
  if (!document.hidden && navigator.onLine) refresh(true)
}
let timer
export function useBuildGoals() {
  if (typeof window !== 'undefined' && getCurrentScope()) {
    if (++subscribers === 1) {
      checkVisible()
      timer = window.setInterval(checkVisible, 30000)
      window.addEventListener('online', checkVisible)
      window.addEventListener('focus', checkVisible)
      document.addEventListener('visibilitychange', checkVisible)
    }
    onScopeDispose(() => {
      if (--subscribers) return
      window.clearInterval(timer)
      window.removeEventListener('online', checkVisible)
      window.removeEventListener('focus', checkVisible)
      document.removeEventListener('visibilitychange', checkVisible)
    })
  }
  return { book, error, localError, save, rename, remove, uid, locked, ready, busy, preview, syncedAt, refresh, whenReady, importLocal }
}
