// 好友對戰：房間邏輯（server/room.js）＋ 連線版對戰來源，用記憶體裡的假伺服器整個跑一遍。
import { describe, it, expect } from 'vitest'
import * as room from '../../../server/room.js'
import { db, createRoller, deciderOf } from '../../engine/index.js'
import { createOnlineBattleSource } from '../online/onlineBattleSource.js'
import { chooseAiAction, randomSetup } from '../ai.js'

const A = 'a'.repeat(32)
const B = 'b'.repeat(32)
const C = 'c'.repeat(32)

// 固定種子的亂數（mulberry32），讓測試每次結果相同
function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

/** 記憶體裡的伺服器：一個房間，資料每次都經過 JSON 來回，確認存進資料庫再讀出來不會壞 */
function server(seed = 1) {
  const rng = seeded(seed)
  const ctx = { db, rng, roller: createRoller(rng) }
  let now = 1_000_000
  let data = null
  const watchers = new Set()
  const save = (r) => {
    data = JSON.parse(JSON.stringify(r))
    for (const fn of watchers) fn(JSON.parse(JSON.stringify(data.pub)))
  }
  const load = () => JSON.parse(JSON.stringify(data))
  return {
    get pub() { return load().pub },
    get priv() { return load().priv },
    get now() { return now },
    advance(ms) { now += ms },
    watch(fn) { watchers.add(fn) },
    create(token, name) { save(room.createRoom({ token, name, now })) },
    join(token, name) {
      const r = room.joinRoom(load(), { token, name, now })
      save(r.room)
      return r.seat
    },
    op(name, token, input = {}) { save(room.OPS[name](load(), { ...input, token, now }, ctx)) },
  }
}

const setupA = () => randomSetup(seeded(11))
const setupB = () => randomSetup(seeded(22))

function started(seed) {
  const s = server(seed)
  s.create(A, 'Ann')
  s.join(B, 'Bob')
  s.op('submitSetup', A, { setup: setupA() })
  s.op('submitSetup', B, { setup: setupB() })
  // 猜拳：單數種子 A 贏，雙數種子 B 贏；贏的人都選先攻
  s.op('pickHand', A, { hand: 'rock' })
  s.op('pickHand', B, { hand: seed % 2 ? 'scissors' : 'paper' })
  s.op('chooseOrder', seed % 2 ? A : B, { first: true })
  return s
}

const codeOf = (fn) => {
  try {
    fn()
  } catch (e) {
    return e.code
  }
  return null
}

describe('房間：加入與配置', () => {
  it('建立後等朋友，第二個人加入就進入配置階段，第三個人進不來', () => {
    const s = server()
    s.create(A, '  Ann\u0007  ')
    expect(s.pub.status).toBe('waiting')
    expect(s.pub.seats[0].name).toBe('Ann')
    expect(s.join(B, 'Bob')).toBe(1)
    expect(s.pub.status).toBe('setup')
    expect(codeOf(() => s.join(C, 'Cat'))).toBe('room-full')
  })

  it('已經在房間裡的人重新加入會回到原本的座位', () => {
    const s = started(3)
    expect(s.join(A, 'x')).toBe(0)
    expect(s.join(B, 'x')).toBe(1)
    expect(s.pub.status).toBe('playing')
  })

  it('太久沒有動靜的房間加入不了，原本在裡面的人也回不去', () => {
    const s = server()
    s.create(A, 'Ann')
    s.advance(room.ROOM_TTL_MS - 1)
    expect(s.join(B, 'Bob')).toBe(1)
    // 加入算一次活動，重新起算
    expect(s.pub.expiresAt).toBe(s.now + room.ROOM_TTL_MS)
    s.advance(room.ROOM_TTL_MS - 1)
    expect(s.join(A, 'x')).toBe(0)
    s.advance(1)
    expect(codeOf(() => s.join(A, 'x'))).toBe('room-not-found')
    expect(codeOf(() => s.join(C, 'Cat'))).toBe('room-not-found')
  })

  it('太久沒有動靜的房間不接受任何操作，也不會因此重新起算', () => {
    const s = started(3)
    s.advance(room.ROOM_TTL_MS - 1)
    s.op('rename', A, { name: 'Ann2' })
    expect(s.pub.seats[0].name).toBe('Ann2')
    s.advance(room.ROOM_TTL_MS)
    const seq = s.pub.seq
    for (const name of Object.keys(room.OPS)) {
      expect(codeOf(() => s.op(name, A, { name: 'x' })), name).toBe('room-not-found')
    }
    expect(s.pub.seq).toBe(seq)
  })

  it('房間資料裡不會出現身分碼原文', () => {
    const s = started(3)
    const all = JSON.stringify({ pub: s.pub, priv: s.priv })
    expect(all).not.toContain(A)
    expect(all).not.toContain(B)
  })

  it('先準備好的人的配置，在對手準備好之前不會公開', () => {
    const s = server()
    s.create(A, 'Ann')
    s.join(B, 'Bob')
    s.op('submitSetup', A, { setup: setupA() })
    expect(s.pub.seats[0].ready).toBe(true)
    expect(s.pub.state).toBeNull()
    expect(JSON.stringify(s.pub)).not.toContain(setupA().pokemonId)
    s.op('cancelSetup', A)
    expect(s.pub.seats[0].ready).toBe(false)
    expect(s.priv.setups[0]).toBeNull()
  })

  it('不合規則的配置會被擋下', () => {
    const s = server()
    s.create(A, 'Ann')
    s.join(B, 'Bob')
    const bad = { ...setupA(), moves: setupA().moves.slice(0, 3) }
    expect(codeOf(() => s.op('submitSetup', A, { setup: bad }))).toBe('rule')
    expect(codeOf(() => s.op('submitSetup', C, { setup: setupA() }))).toBe('not-in-room')
  })

  it('加入後配置階段開始倒數；雙方都準備好就進入猜拳，配置還不公開', () => {
    const s = server()
    s.create(A, 'Ann')
    expect(s.pub.deadline).toBeNull()
    s.join(B, 'Bob')
    expect(s.pub.deadline).toBe(s.now + room.SETUP_MS)
    s.op('submitSetup', A, { setup: setupA() })
    s.advance(5000)
    s.op('submitSetup', B, { setup: setupB() })
    expect(s.pub.status).toBe('rps')
    expect(s.pub.state).toBeNull()
    expect(s.pub.rps).toEqual({ round: 1, picked: [false, false], last: null, hands: null, winner: null })
    expect(s.pub.deadline).toBe(s.now + room.RPS_MS)
    expect(codeOf(() => s.op('cancelSetup', A))).toBe('wrong-phase')
  })
})

describe('房間：猜拳決定先後攻', () => {
  const ready = () => {
    const s = server()
    s.create(A, 'Ann')
    s.join(B, 'Bob')
    s.op('submitSetup', A, { setup: setupA() })
    s.op('submitSetup', B, { setup: setupB() })
    return s
  }

  it('三種拳的勝負', () => {
    expect(room.compareHands('rock', 'scissors')).toBe(1)
    expect(room.compareHands('scissors', 'paper')).toBe(1)
    expect(room.compareHands('paper', 'rock')).toBe(1)
    expect(room.compareHands('scissors', 'rock')).toBe(-1)
    expect(room.compareHands('paper', 'paper')).toBe(0)
  })

  it('先出的拳對手看不到，出了不能改；贏的人選先攻或後攻', () => {
    const s = ready()
    s.op('pickHand', A, { hand: 'paper' })
    expect(s.pub.rps.picked).toEqual([true, false])
    expect(JSON.stringify(s.pub)).not.toContain('paper')
    expect(codeOf(() => s.op('pickHand', A, { hand: 'rock' }))).toBe('already-picked')
    expect(codeOf(() => s.op('pickHand', B, { hand: 'lizard' }))).toBe('bad-request')
    expect(codeOf(() => s.op('pickHand', C, { hand: 'rock' }))).toBe('not-in-room')
    s.op('pickHand', B, { hand: 'scissors' })
    // 分出勝負後還沒開戰，等贏的人（B）選
    expect(s.pub.status).toBe('rps')
    expect(s.pub.state).toBeNull()
    expect(s.pub.rps).toMatchObject({ hands: ['paper', 'scissors'], winner: 1, first: null })
    expect(s.pub.deadline).toBe(s.now + room.RPS_MS)
    expect(codeOf(() => s.op('pickHand', A, { hand: 'rock' }))).toBe('wrong-phase')
    expect(codeOf(() => s.op('chooseOrder', A, { first: true }))).toBe('wrong-phase')
    expect(codeOf(() => s.op('chooseOrder', B, { first: 'yes' }))).toBe('bad-request')
    s.op('chooseOrder', B, { first: true })
    expect(s.pub.status).toBe('playing')
    expect(s.pub.rps).toMatchObject({ winner: 1, first: 1 })
    expect(s.pub.state.firstPlayer).toBe(1)
    expect(s.pub.batch).toEqual({ no: 0, actor: null, events: [] })
    expect(s.pub.deadline).toBe(s.now + room.TURN_MS)
    expect(started(1).pub.state.firstPlayer).toBe(0)
    expect(started(2).pub.state.firstPlayer).toBe(1)
  })

  it('贏的人選後攻：對手先攻', () => {
    const s = ready()
    s.op('pickHand', A, { hand: 'rock' })
    s.op('pickHand', B, { hand: 'scissors' })
    expect(codeOf(() => s.op('chooseOrder', B, { first: false }))).toBe('wrong-phase')
    s.op('chooseOrder', A, { first: false })
    expect(s.pub.status).toBe('playing')
    expect(s.pub.rps).toMatchObject({ winner: 0, first: 1 })
    expect(s.pub.state.firstPlayer).toBe(1)
    expect(s.pub.state.active).toBe(1)
  })

  it('贏的人超時沒選：對手可以請伺服器當作他選先攻', () => {
    const s = ready()
    s.op('pickHand', A, { hand: 'rock' })
    s.op('pickHand', B, { hand: 'scissors' })
    expect(codeOf(() => s.op('claimTimeout', A))).toBe('your-turn')
    expect(codeOf(() => s.op('claimTimeout', B))).toBe('not-yet')
    s.advance(room.RPS_MS)
    s.op('claimTimeout', B)
    expect(s.pub.status).toBe('playing')
    expect(s.pub.state.firstPlayer).toBe(0)
  })

  it('平手就再猜一輪，並公開上一輪雙方出的拳', () => {
    const s = ready()
    s.op('pickHand', B, { hand: 'rock' })
    s.op('pickHand', A, { hand: 'rock' })
    expect(s.pub.status).toBe('rps')
    expect(s.pub.rps).toEqual({ round: 2, picked: [false, false], last: ['rock', 'rock'], hands: null, winner: null })
    s.op('pickHand', A, { hand: 'rock' })
    s.op('pickHand', B, { hand: 'scissors' })
    s.op('chooseOrder', A, { first: true })
    expect(s.pub.state.firstPlayer).toBe(0)
  })

  it('對手超時沒出拳：已經出拳的一方可以請伺服器替對手隨機出', () => {
    const s = ready()
    expect(codeOf(() => s.op('claimTimeout', A))).toBe('your-turn')
    s.op('pickHand', A, { hand: 'rock' })
    expect(codeOf(() => s.op('claimTimeout', A))).toBe('not-yet')
    s.advance(room.RPS_MS)
    let guard = 0
    while (s.pub.rps.winner == null && guard++ < 20) {
      if (!s.pub.rps.picked[0]) s.op('pickHand', A, { hand: 'rock' })
      s.advance(room.RPS_MS)
      s.op('claimTimeout', A)
    }
    expect(s.pub.status).toBe('rps')
    expect(s.pub.rps.hands[0]).toBe('rock')
    expect(room.HANDS).toContain(s.pub.rps.hands[1])
  })
})

describe('房間：對戰', () => {
  it('只有輪到的人能出招，而且不能冒用對手的身分', () => {
    const s = started(5)
    const state = s.pub.state
    const decider = deciderOf(state)
    const tokens = [A, B]
    const action = chooseAiAction(state, 'easy', seeded(9))
    expect(codeOf(() => s.op('act', tokens[1 - decider], { action }))).toBe('rule')
    // 就算動作裡寫的是對手的座位，也會被當成自己的動作
    expect(codeOf(() => s.op('act', tokens[1 - decider], { action: { ...action, player: decider } }))).toBe('rule')
    expect(codeOf(() => s.op('act', C, { action }))).toBe('not-in-room')
    s.op('act', tokens[decider], { action })
    expect(s.pub.batch.no).toBe(1)
    expect(s.pub.batch.actor).toBe(decider)
  })

  it('對手超過時限，等待的一方才能宣告勝利', () => {
    const s = started(5)
    const decider = deciderOf(s.pub.state)
    const tokens = [A, B]
    expect(codeOf(() => s.op('claimTimeout', tokens[1 - decider]))).toBe('not-yet')
    s.advance(room.TURN_MS)
    expect(codeOf(() => s.op('claimTimeout', tokens[decider]))).toBe('your-turn')
    s.op('claimTimeout', tokens[1 - decider])
    expect(s.pub.status).toBe('finished')
    expect(s.pub.endReason).toBe('timeout')
    expect(s.pub.state.winner).toBe(1 - decider)
    expect(s.pub.batch.events).toEqual([{ type: 'battleEnded', winner: 1 - decider, reason: 'timeout' }])
  })

  it('認輸算對手贏；打完後雙方都同意才回到配置階段', () => {
    const s = started(5)
    s.op('forfeit', A)
    expect(s.pub.state.winner).toBe(1)
    expect(s.pub.endReason).toBe('forfeit')
    expect(codeOf(() => s.op('act', B, { action: { type: 'keepRoll' } }))).toBe('wrong-phase')
    s.op('rematch', A)
    expect(s.pub.status).toBe('finished')
    expect(s.pub.rematch).toEqual([true, false])
    s.op('rematch', B)
    expect(s.pub.status).toBe('setup')
    expect(s.pub.state).toBeNull()
    expect(s.pub.rps).toBeNull()
    expect(s.pub.deadline).toBe(s.now + room.SETUP_MS)
    expect(s.pub.seats.map((x) => x.ready)).toEqual([false, false])
  })
})

describe('連線版對戰來源', () => {
  it('兩個玩家透過伺服器打完整場，雙方看到的過程一致', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const s = started(seed)
      const tokens = [A, B]
      const sources = tokens.map((token, seat) =>
        createOnlineBattleSource({ seat, pub: s.pub, send: async (action) => s.op('act', token, { action }) }))
      const seen = [[], []]
      sources.forEach((src, i) => src.subscribe((b) => seen[i].push(b)))
      s.watch((pub) => sources.forEach((src) => src.receive(pub)))
      sources.forEach((src) => src.start())
      expect(seen[0][0]).toEqual({ state: s.pub.state, events: [], actor: null })

      const rng = seeded(seed * 7)
      let guard = 0
      while (s.pub.status === 'playing' && guard++ < 500) {
        const state = sources[0].getState()
        const decider = deciderOf(state)
        const { player, ...action } = chooseAiAction(state, 'easy', rng)
        sources[decider].submit(action)
      }
      expect(s.pub.status).toBe('finished')
      expect(s.pub.endReason).toBe('ko')
      expect(seen[0]).toEqual(seen[1])
      expect(seen[0].at(-1).events.at(-1).type).toBe('battleEnded')
      expect(sources[0].getState()).toEqual(s.pub.state)
    }
  })

  it('中途才進來的人直接看到目前局面；漏掉的步驟不重播', () => {
    const s = started(4)
    const tokens = [A, B]
    const step = () => {
      const state = s.pub.state
      const { player, ...action } = chooseAiAction(state, 'easy', seeded(s.pub.batch.no + 1))
      s.op('act', tokens[deciderOf(state)], { action })
    }
    step()
    step()
    const late = createOnlineBattleSource({ seat: 1, pub: s.pub, send: async () => {} })
    const seen = []
    late.subscribe((b) => seen.push(b))
    late.start()
    expect(seen[0].state).toEqual(s.pub.state)
    expect(seen[0].events).toEqual(s.pub.batch.events)

    // 斷線期間錯過一步：下一次收到時不播事件，只更新局面
    step()
    step()
    late.receive(s.pub)
    expect(seen[1].events).toEqual([])
    expect(seen[1].state).toEqual(s.pub.state)
    // 同一份資料再收到一次不會重複播放
    late.receive(s.pub)
    expect(seen).toHaveLength(2)
  })
})
