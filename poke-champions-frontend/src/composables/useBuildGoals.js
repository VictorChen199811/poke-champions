import { computed } from 'vue'
import { plannerApi } from '../api/plannerApi'
import { goalKey, mergePlanner, newId, signature, validBook } from '../utils/plannerBook'
import { createAccountBook } from './createAccountBook'

const { subscribe, local, book, error, localError, write, uid, locked, ready, busy, syncedAt, refresh, whenReady } = createAccountBook({
  key:'poke-champions:planner:v1', empty:{ rivals:[], goals:[] }, validBook, apiFor:plannerApi, conflict:'plannerSync.conflict',
})
const preview = computed(() => uid.value && ready.value && !localError.value ? mergePlanner(book.value, local.value) : null)

async function importLocal(plan) {
  if (!uid.value || !plan || plan !== preview.value || !(plan.counts.goals || plan.counts.rivals)) return false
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

export function useBuildGoals() {
  subscribe()
  return { book, error, localError, save, rename, remove, uid, locked, ready, busy, preview, syncedAt, refresh, whenReady, importLocal }
}
