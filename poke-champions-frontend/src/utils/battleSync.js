import { validBattle } from './battleLog'

// One in-memory cursor per mounted account. Advance only after all pages have
// arrived. An editor's save response may skip intervening changes on other devices.
export function createBattleSync(api) {
  let cursor = 0
  const entries = new Map()

  async function pull() {
    let after = cursor
    const delta = []
    while (true) {
      const page = await api.changes(after)
      if (!Array.isArray(page?.changes) || typeof page.more !== 'boolean'
          || (page.more && !page.changes.length)) throw new Error('response')
      for (const b of page.changes) {
        if (!b?.id || typeof b.id !== 'string' || !Number.isSafeInteger(b.revision)
            || b.revision <= after || (b.deleted !== true && !validBattle(b))) throw new Error('response')
        after = b.revision
        delta.push(b)
      }
      if (!page.more) break
    }
    if (cursor && !delta.length) return null
    for (const b of delta) entries.set(b.id, b)
    cursor = after
    return [...entries.values()].filter(b => !b.deleted).sort((a, b) => b.playedAt - a.playedAt)
  }

  function missing(records, restoreDeleted = false) {
    return records.filter(b => !entries.has(b.id) || (restoreDeleted && entries.get(b.id).deleted))
  }

  async function merge(records, restoreDeleted = false) {
    if (!records.every(b => validBattle(b) && b.revision > 0)) throw new Error('invalid')
    let added = 0
    for (let i = 0; i < records.length; i += 50) {
      const batch = records.slice(i, i + 50)
      const result = await api.merge(batch, restoreDeleted)
      if (!Number.isInteger(result?.added) || result.added < 0 || result.added > batch.length) throw new Error('response')
      added += result.added
    }
    return added
  }

  return { pull, missing, merge, remove: api.remove }
}
