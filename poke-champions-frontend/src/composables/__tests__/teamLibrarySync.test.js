import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

let user, store
const loading = ref(false)
const read = vi.fn()
const save = vi.fn()
const setItem = vi.fn()
const empty = { folders:[], favorites:[], compare:[] }
const cloud = { ...empty, favorites:[{code:'A',folder:''}] }

vi.mock('../useAuth', () => ({ useAuth:() => ({ user,loading }) }))
vi.mock('../../api/accountBookApi', () => ({ accountBookApi:() => ({ read,save }) }))

describe('team library synchronization', () => {
  beforeEach(async () => {
    vi.resetModules()
    user = ref(null)
    setItem.mockReset()
    vi.stubGlobal('localStorage', { getItem:() => null, setItem })
    read.mockReset().mockResolvedValue({ revision:2,book:cloud })
    save.mockReset().mockResolvedValue({ revision:3 })
    store = (await import('../useTeamLibrary')).useTeamLibrary()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps guest content separate and imports only a confirmed preview', async () => {
    await store.favorite('B')
    await store.editFolder('', 'Rain','B')
    user.value = { uid:'one' }
    await store.whenReady()
    expect(store.codesFor('all')).toEqual(['A'])
    expect(save).not.toHaveBeenCalled()
    const plan = store.preview.value
    expect(await store.importLocal(plan)).toBe(true)
    expect(store.codesFor('all')).toEqual(['A','B'])
    expect(store.preview.value).toBeNull()
    expect(setItem).toHaveBeenCalledTimes(2)
    user.value = null
    expect(store.codesFor('all')).toEqual(['B'])
  })
  it('keeps the server version after a concurrent edit without replaying a delete', async () => {
    user.value = { uid:'one' }
    await store.whenReady()
    save.mockRejectedValueOnce({ response:{ status:409 } })
    read.mockResolvedValueOnce({ revision:3, book:{ ...cloud, compare:['A'] } })
    expect(await store.favorite('A')).toBe(false)
    expect(store.codesFor('all')).toEqual(['A'])
    expect(store.error.value).toBe('library.conflict')
    expect(store.compare.value).toEqual(['A'])
    expect(save).toHaveBeenCalledTimes(1)
  })
  it('ignores an outstanding write when the account changes', async () => {
    user.value = { uid:'one' }
    await store.whenReady()
    let finish
    save.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const writing = store.toggleCompare('A')
    read.mockResolvedValueOnce({ revision:0,book:empty })
    user.value = { uid:'two' }
    await store.whenReady()
    finish({ revision:3 })
    expect(await writing).toBe(false)
    expect(store.compare.value).toEqual([])
    expect(store.saved.value.size).toBe(0)
    expect(setItem).not.toHaveBeenCalled()
  })
})
