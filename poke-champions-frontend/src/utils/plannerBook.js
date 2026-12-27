export const newId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)

// Key order differs between old local snapshots and API responses.
export function signature(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]])) : item)
}

export const goalKey = g => signature([g.rival, g.actor, g.kind, g.kind === 'speed' ? g.rules : g.state])

export function validBook(book) {
  if (!Array.isArray(book?.rivals) || !Array.isArray(book.goals)) return false
  const ids = new Set()
  const unique = row => typeof row?.id === 'string' && !!row.id && !ids.has(row.id) && ids.add(row.id)
  const vector = (v, size) => Array.isArray(v) && v.length === size && v.every(Number.isFinite)
  if (!book.rivals.every(r => unique(r) && typeof r.name === 'string' && r.build?.p &&
    vector(r.build.sp, 6) && vector(r.build.n, 5))) return false
  const rivals = new Set(ids)
  return book.goals.every(g => unique(g) && g.actor && rivals.has(g.rival) &&
    (g.kind === 'speed' ? g.rules : ['ko', 'survive'].includes(g.kind) &&
      g.scenario?.move && g.scenario.attacker?.stats && g.scenario.defender?.stats &&
      g.state?.m?.o && g.state.a && g.state.d))
}

// Merge by content, preserving cloud names. Rewire goals even when matching
// rivals have different IDs. Never let a coincident ID replace a cloud record.
export function mergePlanner(cloud, local) {
  const ids = new Set([...cloud.rivals, ...cloud.goals].map(row => row.id))
  const allocate = id => {
    const result = ids.has(id) ? newId() : id
    ids.add(result)
    return result
  }
  const byBuild = new Map(cloud.rivals.map(r => [signature(r.build), r.id]))
  const byGoal = new Set(cloud.goals.map(goalKey))
  const mapped = new Map()
  const rivals = []
  const goals = []
  for (const r of local.rivals) {
    const key = signature(r.build)
    if (!byBuild.has(key)) {
      const id = allocate(r.id)
      rivals.push({ ...r, id })
      byBuild.set(key, id)
    }
    mapped.set(r.id, byBuild.get(key))
  }
  for (const g of local.goals) {
    const goal = { ...g, rival: mapped.get(g.rival) }
    const key = goalKey(goal)
    if (byGoal.has(key)) continue
    byGoal.add(key)
    goals.push({ ...goal, id: allocate(g.id) })
  }
  return {
    counts: { rivals: rivals.length, goals: goals.length },
    book: { rivals: [...rivals, ...cloud.rivals], goals: [...goals, ...cloud.goals] },
  }
}
