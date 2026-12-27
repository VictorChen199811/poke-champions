import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../useAuth', () => ({ useAuth: () => ({ user: { value: null }, loading: ref(false) }) }))

const build = { p: 'garchomp', sp: [0,0,0,0,0,32], n: [0,0,0,0,1] }
const goal = { kind: 'speed', actor: 'incineroar', rules: { myRank: 1, foeRank: 0, myMult: 1, foeMult: 1, reverse: false } }

async function reload() {
  vi.resetModules()
  return (await import('../useBuildGoals')).useBuildGoals()
}

describe('local rival library', () => {
  beforeEach(() => {
    const storage = new Map()
    vi.stubGlobal('localStorage', { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v) })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('persists distinct variants and deduplicates repeated submissions', async () => {
    const { save, rename } = await reload()
    const id = await save(build, '', goal)
    expect(await save(build, '', goal)).toBe(id)
    await rename(id, 'Fast')
    await save({ ...build, n: [0,0,0,0,0] }, 'Neutral')
    const { book, remove } = await reload()
    expect(book.value.rivals.map(r => r.name)).toEqual(['Neutral', 'Fast'])
    expect(book.value.goals).toHaveLength(1)
    await remove(id)
    expect(book.value.rivals).toHaveLength(1)
    expect(book.value.goals).toHaveLength(0)
  })
  it('keeps a snapshot of each speed condition when editing and removing a goal', async () => {
    const { book, save, remove } = await reload()
    const copy = structuredClone(goal)
    await save(build, '', copy)
    copy.rules.reverse = true
    await save(build, '', copy)
    expect(book.value.goals.map(g => g.rules.reverse)).toEqual([true,false])
    await remove(book.value.goals[0].id)
    expect(book.value.goals).toHaveLength(1)
    expect(book.value.rivals).toHaveLength(1)
  })
  it('keeps the last successful state on storage failure', async () => {
    const { book, error, save, remove } = await reload()
    const id = await save(build, '', goal)
    localStorage.setItem = () => { throw new Error('quota') }
    expect(await remove(id)).toBe(false)
    expect(error.value).toBe('planner.error')
    expect(book.value.rivals[0].id).toBe(id)
  })
})
