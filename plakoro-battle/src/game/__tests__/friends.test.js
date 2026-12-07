// 好友與對戰邀請的邏輯（server/friends.js），用記憶體裡的假資料庫跑。
import { describe, it, expect } from 'vitest'
import { FRIEND_OPS, FRIEND_CODE_RE, MAX_FRIENDS } from '../../../server/friends.js'
import rules from '../../../database.rules.json'

/** 記憶體裡的資料庫：和 Realtime Database 一樣，寫入 null 是刪除，空的節點不存在 */
function memoryStore() {
  const root = {}
  const walk = (path) => path.split('/')
  const get = (path) => {
    let node = root
    for (const key of walk(path)) {
      if (node == null || typeof node !== 'object') return null
      node = node[key]
    }
    return node == null ? null : JSON.parse(JSON.stringify(node))
  }
  const set = (path, value) => {
    const keys = walk(path)
    const trail = [root]
    for (const key of keys.slice(0, -1)) trail.push(trail.at(-1)[key] ??= {})
    if (value === null) delete trail.at(-1)[keys.at(-1)]
    else trail.at(-1)[keys.at(-1)] = JSON.parse(JSON.stringify(value))
    // 清掉變空的節點
    for (let i = keys.length - 2; i >= 0; i--) if (!Object.keys(trail[i + 1]).length) delete trail[i][keys[i]]
  }
  return {
    root,
    get: async (path) => get(path),
    update: async (changes) => { for (const [path, value] of Object.entries(changes)) set(path, value) },
    claim: async (path, value) => (get(path) === null ? (set(path, value), true) : false),
  }
}

function world() {
  const store = memoryStore()
  let now = 1_000_000
  let seq = 0
  const created = []
  const rooms = {
    create: async (input) => {
      const code = `ROOM${String(++seq).padStart(2, '2')}`
      created.push({ code, ...input })
      return { code, expiresAt: now + 600_000, ...(input.format === 'bo3' ? { format: 'bo3' } : {}) }
    },
    check: async (code, token) => {
      if (token !== 'host-token') throw Object.assign(new Error('not-in-room'), { code: 'not-in-room' })
      return { expiresAt: now + 300_000, ...(code === 'BBB333' ? { format: 'bo3' } : {}) }
    },
  }
  const op = (name, uid, input = {}) => FRIEND_OPS[`friends.${name}`](store, { ...input, uid, authName: `auth-${uid}`, now }, { rng: Math.random, rooms })
  return { store, op, created, advance: (ms) => { now += ms }, get: (path) => store.get(path) }
}

const codeOf = async (promise) => {
  try {
    await promise
  } catch (e) {
    return e.code
  }
  return null
}

/** 兩個人互加好友 */
async function friends() {
  const w = world()
  const a = await w.op('me', 'ann', { name: 'Ann' })
  const b = await w.op('me', 'bob', { name: 'Bob' })
  await w.op('request', 'ann', { friendCode: b.code })
  await w.op('accept', 'bob', { target: 'ann' })
  return { w, a, b }
}

describe('好友：代碼與邀請', () => {
  it('第一次使用時領到好友代碼，之後不會變；沒取暱稱就用登入的名字', async () => {
    const w = world()
    const first = await w.op('me', 'ann')
    expect(first.code).toMatch(FRIEND_CODE_RE)
    expect(first.name).toBe('auth-ann')
    expect((await w.op('me', 'ann')).code).toBe(first.code)
    expect(await w.get(`friendCodes/${first.code}`)).toBe('ann')
  })

  it('用代碼寄出邀請：對方收到、自己看得到已寄出；代碼不分大小寫', async () => {
    const w = world()
    await w.op('me', 'ann', { name: 'Ann' })
    const b = await w.op('me', 'bob', { name: 'Bob' })
    expect(await w.op('request', 'ann', { friendCode: ` ${b.code.toLowerCase()} ` })).toEqual({ status: 'sent', name: 'Bob' })
    expect(await w.get('social/bob/requests/ann')).toMatchObject({ name: 'Ann' })
    expect(await w.get('social/ann/sent/bob')).toMatchObject({ name: 'Bob' })
    expect(await w.get('social/ann/friends')).toBeNull()
    // 重複寄不會出錯也不會多一筆
    expect((await w.op('request', 'ann', { friendCode: b.code })).status).toBe('sent')
  })

  it('找不到的代碼、自己的代碼、已經是好友都會被拒絕', async () => {
    const { w, a, b } = await friends()
    expect(await codeOf(w.op('request', 'ann', { friendCode: 'ZZZZZZZZ' }))).toBe('friend-not-found')
    expect(await codeOf(w.op('request', 'ann', { friendCode: 'nope' }))).toBe('friend-not-found')
    expect(await codeOf(w.op('request', 'ann', { friendCode: a.code }))).toBe('friend-self')
    expect(await codeOf(w.op('request', 'ann', { friendCode: b.code }))).toBe('already-friends')
  })

  it('接受後雙方都在彼此的名單裡，邀請清掉', async () => {
    const { w } = await friends()
    expect(await w.get('social/ann/friends/bob')).toMatchObject({ name: 'Bob' })
    expect(await w.get('social/bob/friends/ann')).toMatchObject({ name: 'Ann' })
    expect(await w.get('social/bob/requests')).toBeNull()
    expect(await w.get('social/ann/sent')).toBeNull()
  })

  it('沒有收到邀請不能單方面接受', async () => {
    const w = world()
    await w.op('me', 'ann')
    await w.op('me', 'bob')
    expect(await codeOf(w.op('accept', 'ann', { target: 'bob' }))).toBe('request-not-found')
    expect(await codeOf(w.op('accept', 'ann', { target: 'ann' }))).toBe('bad-request')
    expect(await codeOf(w.op('accept', 'ann', { target: 'a/b' }))).toBe('bad-request')
  })

  it('雙方互相寄邀請就直接成為好友', async () => {
    const w = world()
    const a = await w.op('me', 'ann', { name: 'Ann' })
    const b = await w.op('me', 'bob', { name: 'Bob' })
    await w.op('request', 'ann', { friendCode: b.code })
    expect((await w.op('request', 'bob', { friendCode: a.code })).status).toBe('friends')
    expect(await w.get('social/ann/friends/bob')).not.toBeNull()
    expect(await w.get('social/ann/sent')).toBeNull()
  })

  it('拒絕、收回邀請後兩邊都不留紀錄', async () => {
    const w = world()
    await w.op('me', 'ann')
    const b = await w.op('me', 'bob')
    await w.op('request', 'ann', { friendCode: b.code })
    await w.op('decline', 'bob', { target: 'ann' })
    expect(await w.get('social/bob/requests')).toBeNull()
    expect(await w.get('social/ann/sent')).toBeNull()
    await w.op('request', 'ann', { friendCode: b.code })
    await w.op('cancel', 'ann', { target: 'bob' })
    expect(await w.get('social/bob/requests')).toBeNull()
  })

  it('改暱稱後好友名單上的名字跟著改', async () => {
    const { w } = await friends()
    await w.op('me', 'ann', { name: 'Annie' })
    expect(await w.get('social/bob/friends/ann/name')).toBe('Annie')
  })

  it('好友名單滿了不能再加', async () => {
    const w = world()
    await w.op('me', 'ann')
    const b = await w.op('me', 'bob')
    const full = {}
    for (let i = 0; i < MAX_FRIENDS; i++) full[`social/ann/friends/u${i}`] = { name: '', since: 1 }
    await w.store.update(full)
    expect(await codeOf(w.op('request', 'ann', { friendCode: b.code }))).toBe('friends-full')
  })

  it('移除好友：雙方名單與彼此的對戰邀請都清掉', async () => {
    const { w } = await friends()
    await w.op('invite', 'ann', { target: 'bob', token: 't' })
    await w.op('remove', 'bob', { target: 'ann' })
    expect(await w.get('social/ann')).toEqual({ profile: expect.anything() })
    expect(await w.get('social/bob')).toEqual({ profile: expect.anything() })
  })
})

describe('好友：對戰邀請', () => {
  it('邀請好友會開一個新房間，對方收到房間代碼與過期時間', async () => {
    const { w } = await friends()
    const res = await w.op('invite', 'ann', { target: 'bob', token: 'tok' })
    expect(res).toEqual({ code: 'ROOM21', seat: 0 })
    expect(w.created[0]).toMatchObject({ token: 'tok', name: 'Ann' })
    expect(await w.get('social/bob/invites/ann')).toEqual({ name: 'Ann', room: 'ROOM21', at: 1_000_000, expiresAt: 1_600_000 })
  })

  it('邀請時可以選三戰兩勝：房間用這個賽制開，邀請也標出來', async () => {
    const { w } = await friends()
    await w.op('invite', 'ann', { target: 'bob', token: 'tok', format: 'bo3' })
    expect(w.created[0]).toMatchObject({ token: 'tok', format: 'bo3' })
    expect(await w.get('social/bob/invites/ann')).toMatchObject({ room: 'ROOM21', format: 'bo3' })
    // 沒選賽制就不帶，房間照預設開
    await w.op('invite', 'bob', { target: 'ann', token: 'tok2' })
    expect(w.created[1]).not.toHaveProperty('format')
    expect(await w.get('social/ann/invites/bob')).not.toHaveProperty('format')
  })

  it('邀請進現有的三戰兩勝房間，邀請也會標出賽制', async () => {
    const { w } = await friends()
    await w.op('invite', 'ann', { target: 'bob', token: 'host-token', code: 'BBB333' })
    expect(await w.get('social/bob/invites/ann')).toMatchObject({ room: 'BBB333', format: 'bo3' })
  })

  it('也可以邀請進自己已經開好的房間；不在那個房間裡就不行', async () => {
    const { w } = await friends()
    await w.op('invite', 'ann', { target: 'bob', token: 'host-token', code: 'ABC234' })
    expect(await w.get('social/bob/invites/ann')).toMatchObject({ room: 'ABC234', expiresAt: 1_300_000 })
    expect(w.created).toHaveLength(0)
    expect(await codeOf(w.op('invite', 'ann', { target: 'bob', token: 'other', code: 'ABC234' }))).toBe('not-in-room')
    expect(await codeOf(w.op('invite', 'ann', { target: 'bob', token: 'host-token', code: 'bad' }))).toBe('room-not-found')
  })

  it('不是好友不能邀請，也不會開房間', async () => {
    const w = world()
    await w.op('me', 'ann')
    await w.op('me', 'bob')
    expect(await codeOf(w.op('invite', 'ann', { target: 'bob', token: 't' }))).toBe('not-friends')
    expect(w.created).toHaveLength(0)
  })

  it('對方可以處理掉邀請，寄出的人也可以收回', async () => {
    const { w } = await friends()
    await w.op('invite', 'ann', { target: 'bob', token: 't' })
    await w.op('dismiss', 'bob', { target: 'ann' })
    expect(await w.get('social/bob/invites')).toBeNull()
    await w.op('invite', 'ann', { target: 'bob', token: 't' })
    await w.op('uninvite', 'ann', { target: 'bob' })
    expect(await w.get('social/bob/invites')).toBeNull()
  })
})

describe('資料庫規則', () => {
  const { social, presence, friendCodes } = rules.rules.plakoro
  it('好友資料只有本人讀得到，玩家端不能寫', () => {
    expect(social.$uid['.read']).toBe('auth != null && auth.uid === $uid')
    expect(JSON.stringify(social)).not.toContain('.write')
    expect(rules.rules['.write']).toBe(false)
    expect(friendCodes).toEqual({ '.read': false, '.write': false })
  })
  it('在線狀態只有本人能寫，本人與好友能讀', () => {
    expect(presence.$uid.$conn['.write']).toBe('auth != null && auth.uid === $uid')
    expect(presence.$uid['.read']).toContain("'/friends/' + $uid")
  })
})
