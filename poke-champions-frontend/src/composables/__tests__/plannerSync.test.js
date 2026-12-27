import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mergePlanner } from '../../utils/plannerBook'

let user
const loading = ref(false)
const read = vi.fn()
const save = vi.fn()
vi.mock('../useAuth', () => ({ useAuth: () => ({ user, loading }) }))
vi.mock('../../api/plannerApi', () => ({ plannerApi: () => ({ read, save }) }))

const build = { p: 'garchomp', sp: [0,0,0,0,0,32], n: [0,0,0,0,1] }
const rival = { id: 'local', build, name: 'Guest' }
const goal = { id: 'g', actor: 'incineroar', rival: rival.id, kind: 'speed',
  rules: { reverse:false, myRank:0, myMult:1, foeRank:0, foeMult:1 } }
const guest = { rivals: [rival], goals: [goal] }
const cloud = { rivals: [{ ...rival, id:'remote', name:'Account' }], goals: [] }
const empty = { rivals: [], goals: [] }

describe('planner import', () => {
  it('preserves cloud names, remaps links and does not import the same data twice', () => {
    const result = mergePlanner(cloud, guest)
    expect(result.counts).toEqual({ rivals:0, goals:1 })
    expect(result.book.rivals[0].name).toBe('Account')
    expect(result.book.goals[0].rival).toBe('remote')
    expect(mergePlanner(result.book, guest).counts).toEqual({ rivals:0, goals:0 })
  })
  it('remaps collisions without replacing a different configuration', () => {
    const other = { ...rival, build:{ ...build, p:'pikachu' } }
    const result = mergePlanner({ rivals:[other], goals:[goal] }, guest)
    expect(result.book.goals[0].id).not.toBe(goal.id)
    expect(result.book.rivals[0].id).not.toBe(other.id)
    expect(result.book.goals[0].rival).toBe(result.book.rivals[0].id)
    expect(result.book.rivals[1]).toEqual(other)
    expect(mergePlanner(result.book, guest).counts).toEqual({ rivals:0, goals:0 })
  })
})

describe('account session', () => {
  let store
  beforeEach(async () => {
    vi.resetModules()
    user = ref(null)
    loading.value = false
    read.mockReset().mockResolvedValue({ revision:3, book:cloud })
    save.mockReset().mockResolvedValue({ revision:4 })
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(guest), setItem: vi.fn() })
    store = (await import('../useBuildGoals')).useBuildGoals()
    user.value = { uid:'one' }
    await store.whenReady()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('imports only on confirmation and never writes account data to guest storage', async () => {
    expect(save).not.toHaveBeenCalled()
    const plan = store.preview.value
    expect(await store.importLocal(plan)).toBe(true)
    expect(save).toHaveBeenCalledWith(3, plan.book)
    expect(await store.importLocal(plan)).toBe(false)
    expect(await store.importLocal(store.preview.value)).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    expect(localStorage.setItem).not.toHaveBeenCalled()
    user.value = null
    expect(store.book.value).toEqual(guest)
  })
  it('uses the last committed revision and refreshes after conflicts without retrying a delete', async () => {
    read.mockResolvedValueOnce(null)
    await store.refresh()
    expect(read).toHaveBeenLastCalledWith(3)
    expect(store.book.value).toEqual(cloud)
    save.mockRejectedValueOnce({response:{status:409}})
    const next = { rivals:[{...cloud.rivals[0], name:'Elsewhere'}], goals:[] }
    read.mockResolvedValueOnce({ revision:4, book:next })
    expect(await store.remove('remote')).toBe(false)
    expect(store.error.value).toBe('plannerSync.conflict')
    expect(store.book.value).toEqual(next)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(3, empty)
  })
  it('ignores reads that complete after logout', async () => {
    const late = Promise.withResolvers()
    read.mockReturnValueOnce(late.promise)
    const refresh = store.refresh()
    user.value = null
    late.resolve({ revision:4, book:empty })
    await refresh
    expect(store.book.value).toEqual(guest)
  })
  it('drops delayed write results on account switch and invalidates the old import dialog', async () => {
    const late = Promise.withResolvers()
    save.mockReturnValueOnce(late.promise)
    const plan = store.preview.value
    const writing = store.rename('remote','private')
    read.mockResolvedValueOnce({ revision:0, book:empty })
    user.value = { uid:'two' }
    expect(store.book.value).toEqual(empty)
    await store.whenReady()
    late.resolve({ revision:4 })
    expect(await writing).toBe(false)
    expect(await store.importLocal(plan)).toBe(false)
    expect(store.book.value).toEqual(empty)
  })
  it('does not treat network failure as success or fall back to guest writes', async () => {
    save.mockRejectedValueOnce(new Error('offline'))
    expect(await store.remove('remote')).toBe(false)
    expect(store.book.value).toEqual(cloud)
    expect(store.error.value).toBe('plannerSync.unavailable')
    expect(localStorage.setItem).not.toHaveBeenCalled()
  })
})
