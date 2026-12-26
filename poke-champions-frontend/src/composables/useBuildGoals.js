import { ref, shallowRef } from 'vue'

const key = 'poke-champions:planner:v1'
const error = ref(false)
const empty = { rivals: [], goals: [] }
const newId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(key)) || empty
    if (!Array.isArray(parsed.rivals) || !Array.isArray(parsed.goals)) throw new Error()
    const rivals = parsed.rivals.filter(r => r?.id && typeof r.name === 'string' && r.build?.p &&
      Array.isArray(r.build.sp) && r.build.sp.length === 6 && r.build.sp.every(Number.isFinite) &&
      Array.isArray(r.build.n) && r.build.n.length === 5 && r.build.n.every(Number.isFinite))
    const goals = parsed.goals.filter(g => g?.id && g.actor && rivals.some(r => r.id === g.rival) &&
      (g.kind === 'speed' ? g.rules : ['ko', 'survive'].includes(g.kind) &&
        g.scenario?.move && g.scenario.attacker?.stats && g.scenario.defender?.stats &&
        g.state?.m?.o && g.state.a && g.state.d))
    return { rivals, goals }
  } catch {
    error.value = true
    return empty
  }
}
const book = shallowRef(read())
if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key === key || !e.key) book.value = read()
  })
}

function write(data) {
  try {
    const snapshot = JSON.stringify(data)
    localStorage.setItem(key, snapshot)
    book.value = JSON.parse(snapshot)
    error.value = false
    return true
  } catch {
    error.value = true
    return false
  }
}

function save(build, name, goal) {
  const { rivals, goals } = book.value
  const found = rivals.find(r => JSON.stringify(r.build) === JSON.stringify(build))
  const rival = found || { id: newId(), build, name }
  const next = { rivals: found ? rivals : [rival, ...rivals], goals }
  if (goal) {
    const same = g => g.rival === rival.id && g.actor === goal.actor && g.kind === goal.kind &&
      (g.kind === 'speed' ? JSON.stringify(g.rules) === JSON.stringify(goal.rules)
        : JSON.stringify(g.state) === JSON.stringify(goal.state))
    if (!goals.some(same)) next.goals = [{ ...goal, rival: rival.id, id: newId() }, ...goals]
  }
  return write(next) ? rival.id : null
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
  return { book, error, save, rename, remove }
}
