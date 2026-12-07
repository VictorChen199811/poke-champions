// 官方規則與 FAQ 的判定案例。註解裡的「基本 #n」「招式 #n」是官方 FAQ 兩個分類中的題號順序。
import { describe, it, expect } from 'vitest'
import cards from '../../data/cards.json'
import {
  buildDb, createBattle, applyAction, legalMoves, energyDiceCount, isMoveSupported,
  checkCost, validateDie, createRoller, RuleError, deciderOf, CONVEX_TYPES, CONCAVE_TYPES,
} from '../engine.js'

const db = buildDb(cards)
const DIE = { fixed: ['grass', 'dark'], single: ['water', 'electric'], double: [['psychic', 'fighting'], ['dark', 'steel']] }
const DICE = [DIE, DIE, DIE]

const E = (...types) => types // 一顆骰擲出的能量
const x2 = (t) => [t, t]

function moveId(pokemon, nameJa) {
  const m = cards.moves.find((c) => c.pokemon === pokemon && c.nameJa === nameJa)
  if (!m) throw new Error(`找不到 ${pokemon} 的 ${nameJa}`)
  return m.id
}

/** 指定要用到的招式，其餘用該寶可夢其他已支援的招式補滿 4 張 */
function loadout(pokemon, names = []) {
  const ids = names.map((n) => moveId(pokemon, n))
  for (const m of cards.moves) {
    if (ids.length >= 4) break
    if (m.pokemon === pokemon && !ids.includes(m.id) && isMoveSupported(m)) ids.push(m.id)
  }
  return { pokemonId: pokemon, moves: ids, dice: DICE }
}

/** 照劇本出骰的擲骰器：能量與角色骰各一個佇列，用完的能量骰擲出空面 */
function battle(first, second) {
  const energyQueue = []
  const charQueue = []
  const evoQueue = []
  const roller = {
    energy: () => energyQueue.shift() ?? [],
    evolution: () => {
      if (!evoQueue.length) throw new Error('劇本沒有準備進化骰結果')
      return evoQueue.shift()
    },
    char: () => {
      if (!charQueue.length) throw new Error('劇本沒有準備角色骰結果')
      return charQueue.shift()
    },
  }
  /** 多擲要選骰子時，劇本沒有另外指定就照編號從頭選，接著用劇本剩下的能量擲完 */
  const finishExtra = (r) => {
    let { state } = r
    const events = [...r.events]
    while (state.pending?.kind === 'extraEnergy') {
      const base = state.players[state.active].dice.length
      const dice = Array.from({ length: state.pending.count }, (_, k) => k % base)
      const next = applyAction(db, state, { type: 'extraEnergy', player: state.active, dice }, roller)
      state = next.state
      events.push(...next.events)
    }
    return { state, events }
  }
  const b = {
    state: createBattle(db, { players: [first, second].map((x) => (Array.isArray(x) ? loadout(...x) : x)) }),
    events: [],
    get hp() {
      return b.state.players.map((p) => p.hp)
    },
    /** 現在輪到的玩家使用招式 */
    use(nameJa, { energy = [], char = [], evo = [] } = {}) {
      const player = b.state.active
      energyQueue.length = 0
      charQueue.length = 0
      evoQueue.length = 0
      energyQueue.push(...energy)
      charQueue.push(...char)
      evoQueue.push(...evo)
      const id = moveId(b.state.players[player].pokemonId, nameJa)
      const r = finishExtra(applyAction(db, b.state, { type: 'useMove', player, moveId: id }, roller))
      b.state = r.state
      b.events = r.events
      expect(charQueue, `${nameJa}：角色骰劇本沒用完`).toEqual([])
      expect(evoQueue, `${nameJa}：進化骰劇本沒用完`).toEqual([])
      return r.events
    },
    /** 現在輪到的玩家能量檢定失敗，什麼都沒發生 */
    whiff() {
      const player = b.state.active
      energyQueue.length = 0
      const r = finishExtra(applyAction(db, b.state, { type: 'useMove', player, moveId: legalMoves(b.state)[0] }, roller))
      b.state = r.state
      b.events = r.events
    },
    lock(nameJa) {
      const player = b.state.active
      const id = moveId(b.state.players[1 - player].pokemonId, nameJa)
      const r = applyAction(db, b.state, { type: 'lockMove', player, moveId: id }, roller)
      b.state = r.state
      b.events = r.events
    },
    /** 現在該做決定的玩家送出動作（回合中途的選擇用）；可先排好接下來的擲骰結果 */
    act(action, { energy = [], char = [] } = {}) {
      energyQueue.length = 0
      charQueue.length = 0
      energyQueue.push(...energy)
      charQueue.push(...char)
      const r = applyAction(db, b.state, { ...action, player: deciderOf(b.state) }, roller)
      b.state = r.state
      b.events = r.events
      return r.events
    },
    damageDealt: () => b.events.filter((e) => e.type === 'damage').reduce((s, e) => s + e.amount, 0),
  }
  return b
}

describe('基本流程', () => {
  it('先攻第一回合只擲 2 顆能量骰，之後 3 顆（あそびかた、基本 #23）', () => {
    const b = battle(['pikachu'], ['eevee'])
    expect(energyDiceCount(b.state)).toBe(2)
    b.whiff()
    expect(energyDiceCount(b.state)).toBe(3)
    b.whiff()
    expect(energyDiceCount(b.state)).toBe(3)
  })

  it('不能連續兩回合用同一個招式，但可以兩招交替（あそびかた、基本 #18）', () => {
    const b = battle(['pikachu', ['かじる', 'でんきショック']], ['eevee'])
    b.use('かじる', { energy: [E('electric')], char: ['left'] })
    b.whiff()
    expect(legalMoves(b.state)).not.toContain(moveId('pikachu', 'かじる'))
    expect(() => b.use('かじる', { energy: [E('electric')] })).toThrow(RuleError)
    b.use('でんきショック', { energy: [x2('electric')], char: ['handstand'] })
    b.whiff()
    expect(legalMoves(b.state)).toContain(moveId('pikachu', 'かじる'))
  })

  it('能量檢定失敗時不擲角色骰，回合直接結束（基本 #20、招式 #41 ハサミギロチン）', () => {
    const b = battle(['pikachu'], ['pinsir', ['ハサミギロチン']])
    b.whiff()
    // 需要 5 個草，只擲出 4 個；char 佇列留空，若引擎去擲角色骰會直接丟錯
    b.use('ハサミギロチン', { energy: [x2('grass'), E('grass'), E('grass')] })
    expect(b.hp).toEqual([120, 120])
    expect(b.events.some((e) => e.type === 'moveFailed' && e.reason === 'energy')).toBe(true)
    expect(b.state.active).toBe(0)
  })

  it('無色能量可用任何類型支付（基本 #33、招式 #61 ぜんりょくダッシュ）', () => {
    expect(checkCost(['normal', 'normal', 'normal', 'normal', 'normal'], ['grass', 'fire', 'water', 'electric', 'dark'])).toBe(true)
    expect(checkCost(['normal', 'normal', 'normal', 'normal', 'normal'], ['grass', 'fire', 'water', 'electric'])).toBe(false)
    expect(checkCost(['water', 'water', 'normal', 'normal'], ['water', 'electric', 'electric', 'electric', 'water'])).toBe(true)
    expect(checkCost(['water', 'water', 'normal', 'normal'], ['water', 'electric', 'electric', 'electric'])).toBe(false)
  })

  it('雙能量晶片一面算 2 個能量（招式 #6 ドラゴンブラスト、#7 スケイルプレス）', () => {
    const b = battle(['pikachu'], ['dragonite', ['ドラゴンブラスト', 'スケイルプレス']])
    b.whiff()
    b.use('ドラゴンブラスト', { energy: [E('water', 'electric'), E('water', 'electric'), E('water', 'electric')], char: ['handstand'] })
    expect(b.hp[0]).toBe(60)
    b.whiff()
    b.use('スケイルプレス', { energy: [E('water', 'electric'), x2('electric'), E('water')], char: ['handstand'] })
    expect(b.hp[0]).toBe(30)
  })

  it('弱點 +20 在招式傷害與角色骰追加合計後只算一次（基本 #25）', () => {
    const b = battle(['pikachu', ['かじる']], ['squirtle'])
    b.use('かじる', { energy: [E('electric')], char: ['stand'] })
    expect(b.hp[1]).toBe(120 - (10 + 30 + 20))
  })

  it('回復不能超過最大 HP（基本 #27、招式 #49 ギガドレイン）', () => {
    const b = battle(['pikachu'], ['bulbasaur', ['ギガドレイン']])
    b.whiff()
    b.use('ギガドレイン', { energy: [x2('grass'), x2('grass')], char: ['stand'] })
    expect(b.hp[1]).toBe(120)
    b.state.players[1].hp = 50
    b.whiff()
    b.whiff()
    b.whiff()
    b.use('ギガドレイン', { energy: [x2('grass'), x2('grass')], char: ['left'] })
    expect(b.hp[1]).toBe(90)
  })

  it('雙方 HP 同時歸零時，使用招式的一方落敗（基本 #28、招式 #57 ボルテッカー）', () => {
    const b = battle(['pikachu', ['ボルテッカー']], ['eevee'])
    b.state.players[0].hp = 30
    b.state.players[1].hp = 40
    b.use('ボルテッカー', { energy: [x2('electric'), x2('electric')], char: ['left'] })
    expect(b.state.phase).toBe('finished')
    expect(b.state.winner).toBe(1)
    expect(() => b.whiff()).toThrow(RuleError)
  })

  it('一般擊倒由使用招式的一方獲勝', () => {
    const b = battle(['pikachu', ['かじる']], ['eevee'])
    b.state.players[1].hp = 10
    b.use('かじる', { energy: [E('electric')], char: ['left'] })
    expect(b.state.winner).toBe(0)
  })
})

describe('能量骰增減', () => {
  it('增加與減少互相抵銷（招式 #43 ヒートアップ × コールドブレス）', () => {
    const b = battle(['charmander', ['ヒートアップ']], ['articuno', ['コールドブレス']])
    b.use('ヒートアップ', { energy: [x2('fire')], char: ['stand'] })
    b.use('コールドブレス', { energy: [x2('water'), E('water')], char: ['stand'] })
    expect(energyDiceCount(b.state)).toBe(3)
  })

  it('多擲時先擲 3 顆，再從中選幾顆追加（招式 #51 ヒートアップ）', () => {
    const b = battle(['charmander', ['ヒートアップ', 'フレアストーム']], ['eevee'])
    b.use('ヒートアップ', { energy: [x2('fire')], char: ['back'] })
    b.whiff()
    expect(energyDiceCount(b.state)).toBe(5)
    const events = b.use('フレアストーム', { energy: [E('fire'), E('fire'), E('fire'), E('fire'), E('fire')], char: ['stand'] })
    const rolls = events.filter((e) => e.type === 'energyRoll')
    // 先擲 3 顆、還沒檢定；選好之後再多 2 顆，這時才檢定
    expect(rolls[0]).toMatchObject({ success: null })
    expect(rolls[0].rolls).toHaveLength(3)
    expect(rolls[1]).toMatchObject({ success: true, added: [3, 4] })
    expect(rolls[1].rolls).toHaveLength(5)
    // 招式 #52：擲出 5 個火 → 20 + 5×10（前一回合ヒートアップ本身也造成 10）
    expect(b.damageDealt()).toBe(70)
    expect(b.hp[1]).toBe(120 - 10 - 70)
  })

  it('多擲是看過第一次的結果才選：要等選完才檢定，選的顆數與對象都要合法（招式 #51）', () => {
    const b = battle(['charmander', ['ヒートアップ', 'フレアストーム']], ['eevee'])
    b.use('ヒートアップ', { energy: [x2('fire')], char: ['back'] })
    b.whiff()
    const id = moveId('charmander', 'フレアストーム')
    const fire = { energy: () => E('fire'), char: () => 'stand', evolution: () => false }
    const first = applyAction(db, b.state, { type: 'useMove', player: 0, moveId: id }, fire)
    expect(first.state.pending).toEqual({ kind: 'extraEnergy', player: 0, count: 2 })
    expect(deciderOf(first.state)).toBe(0)
    expect(first.events.some((e) => e.type === 'damage')).toBe(false)
    // 這時不能做別的事，也不能少選、多選、選不存在的骰子、同一顆選兩次
    expect(() => applyAction(db, first.state, { type: 'useMove', player: 0, moveId: id }, fire)).toThrow(RuleError)
    for (const dice of [[0], [0, 1, 2], [0, 3], [1, 1], undefined]) {
      expect(() => applyAction(db, first.state, { type: 'extraEnergy', player: 0, dice }, fire), JSON.stringify(dice)).toThrow(RuleError)
    }
    expect(() => applyAction(db, first.state, { type: 'extraEnergy', player: 1, dice: [0, 1] }, fire)).toThrow(RuleError)
    const done = applyAction(db, first.state, { type: 'extraEnergy', player: 0, dice: [2, 0] }, fire)
    expect(done.events.find((e) => e.type === 'energyRoll').rolls.map((r) => r.die)).toEqual([0, 1, 2, 2, 0])
    expect(done.events.some((e) => e.type === 'damage')).toBe(true)
    expect(done.state.active).toBe(1)
  })

  it('第一次擲出的能量已經夠了就不再多擲；但招式有「每擲出 1 個能量…」的效果時還是要選', () => {
    // ヒートアップ（消耗：火）沒有看能量數量的效果
    const b = battle(['charmander', ['ヒートアップ', 'フレアストーム']], ['eevee'])
    b.whiff()
    b.whiff()
    b.state.players[0].lastTurn = null // 上一回合用過哪一招不是這裡要測的
    b.state.players[0].current.energyDelta = 2
    const heat = moveId('charmander', 'ヒートアップ')
    const fire = { energy: () => E('fire'), char: () => 'stand', evolution: () => false }
    const r = applyAction(db, b.state, { type: 'useMove', player: 0, moveId: heat }, fire)
    const roll = r.events.find((e) => e.type === 'energyRoll')
    expect(roll).toMatchObject({ success: true, extraSkipped: 2 })
    expect(roll.rolls).toHaveLength(3)
    expect(r.state.pending?.kind).not.toBe('extraEnergy')
    // 第一次不夠時照常要選
    const none = { energy: () => E('water'), char: () => 'stand', evolution: () => false }
    expect(applyAction(db, b.state, { type: 'useMove', player: 0, moveId: heat }, none).state.pending).toMatchObject({ kind: 'extraEnergy', count: 2 })
    // フレアストーム每擲出 1 個火追加傷害：能量夠了還是要讓玩家多擲
    const storm = moveId('charmander', 'フレアストーム')
    expect(applyAction(db, b.state, { type: 'useMove', player: 0, moveId: storm }, fire).state.pending).toMatchObject({ kind: 'extraEnergy', count: 2 })
  })

  it('出招時指定的骰子只在少擲時有用；多擲時第一次一定是手上的每一顆各擲一次', () => {
    const b = battle(['charmander', ['ヒートアップ', 'フレアストーム']], ['eevee'])
    b.use('ヒートアップ', { energy: [x2('fire')], char: ['back'] })
    b.whiff()
    const id = moveId('charmander', 'フレアストーム')
    const r = applyAction(db, b.state, { type: 'useMove', player: 0, moveId: id, dice: [0, 0, 0, 1, 2] }, { energy: () => [], char: () => 'stand', evolution: () => false })
    expect(r.events.find((e) => e.type === 'energyRoll').rolls.map((x) => x.die)).toEqual([0, 1, 2])
  })

  it('減少後剩 1 顆（招式 #56 10まんボルト）', () => {
    const b = battle(['pikachu', ['10まんボルト']], ['eevee'])
    b.use('10まんボルト', { energy: [x2('electric'), E('electric')], char: ['handstand'] })
    expect(b.hp[1]).toBe(90)
    b.whiff()
    expect(energyDiceCount(b.state)).toBe(1)
  })

  it('減到 0 顆時仍要選招式，但一定失敗（基本 #41、招式 #28 ハンマーストライク × はっけい）', () => {
    const b = battle(['tinkatink', ['ハンマーストライク']], ['lucario', ['はっけい']])
    b.use('ハンマーストライク', { energy: [x2('psychic'), E('psychic')], char: ['left'] })
    b.use('はっけい', { energy: [x2('fighting'), E('water')], char: ['stand'] })
    expect(energyDiceCount(b.state)).toBe(0)
    const hp = b.hp
    b.whiff()
    expect(b.events.find((e) => e.type === 'energyRoll').rolls).toHaveLength(0)
    expect(b.hp).toEqual(hp)
    expect(b.state.active).toBe(1)
  })

  it('「再使用一次」沿用同樣的骰數（招式 #55、#58 やどりぎのタネ × エレキラッシュ）', () => {
    const b = battle(['bulbasaur', ['やどりぎのタネ']], ['pikachu', ['エレキラッシュ']])
    b.use('やどりぎのタネ', { energy: [x2('grass')], char: ['stand'] })
    expect(energyDiceCount(b.state)).toBe(2)
    const events = b.use('エレキラッシュ', {
      energy: [x2('electric'), E('grass'), x2('electric'), E('grass'), E('fire'), E('fire')],
      char: ['stand', 'back'],
    })
    const rolls = events.filter((e) => e.type === 'energyRoll')
    expect(rolls.map((r) => r.rolls.length)).toEqual([2, 2, 2])
    expect(rolls.map((r) => r.success)).toEqual([true, true, false])
    expect(b.hp).toEqual([120 - 20 - 20, 120 - 10]) // エレキラッシュ命中兩次；皮卡丘先前吃了やどりぎ的 10
    // 自己下一回合多 1 顆
    expect(energyDiceCount(b.state)).toBe(4)
  })

  it('先攻第一回合的「再使用一次」也維持 2 顆（招式 #59）', () => {
    const b = battle(['pikachu', ['エレキラッシュ']], ['eevee'])
    const events = b.use('エレキラッシュ', { energy: [x2('electric'), E('grass'), E('grass'), E('grass')], char: ['stand'] })
    expect(events.filter((e) => e.type === 'energyRoll').map((r) => r.rolls.length)).toEqual([2, 2])
    expect(b.hp[1]).toBe(100)
  })
})

describe('減傷與免傷', () => {
  it('減傷後可能變成 0（招式 #53、#54 シェルアタック × つるのムチ）', () => {
    for (const [char, expected] of [['left', 0], ['stand', 10]]) {
      const b = battle(['squirtle', ['シェルアタック']], ['bulbasaur', ['つるのムチ']])
      b.use('シェルアタック', { energy: [x2('water'), E('water')], char: ['stand'] })
      b.use('つるのムチ', { energy: [E('grass')], char: [char] })
      expect(120 - b.hp[0]).toBe(expected)
    }
  })

  it('減傷只保護到對手的下一個回合', () => {
    const b = battle(['squirtle', ['シェルアタック']], ['bulbasaur', ['つるのムチ', 'はっぱカッター']])
    b.use('シェルアタック', { energy: [x2('water'), E('water')], char: ['stand'] })
    b.whiff()
    b.whiff()
    b.use('はっぱカッター', { energy: [x2('grass')], char: ['handstand'] })
    expect(b.hp[0]).toBe(100)
  })

  it('「再使用一次」每次各扣一次減傷（招式 #38 ロックウォール × エレキラッシュ）', () => {
    const b = battle(['onix', ['ロックウォール']], ['pikachu', ['エレキラッシュ']])
    b.use('ロックウォール', { energy: [x2('fighting'), E('fighting')], char: ['stand'] })
    const hp = b.hp[0]
    b.use('エレキラッシュ', { energy: [x2('electric'), E('fire'), E('fire'), x2('electric')], char: ['stand', 'stand'] })
    expect(b.hp[0]).toBe(hp)
  })

  it('一招擲多次角色骰時，合計傷害只扣一次減傷（招式 #39 ロックウォール × ボルトラッシュ）', () => {
    const b = battle(['onix', ['ロックウォール']], ['zapdos', ['ボルトラッシュ']])
    b.use('ロックウォール', { energy: [x2('fighting'), E('fighting')], char: ['stand'] })
    b.use('ボルトラッシュ', { energy: [x2('electric'), x2('electric')], char: ['stand', 'left', 'handstand'] })
    expect(b.damageDealt()).toBe(40)
  })

  it('指定方向免傷，擲多次時只要出現一次就免傷（招式 #8、#9 ふわふわひこう）', () => {
    const cases = [
      ['ツメできりさく', [x2('electric')], ['left'], 0],
      ['ツメできりさく', [x2('electric')], ['stand'], 40],
      ['ハリケーンテール', [x2('electric'), x2('fire')], ['stand', 'stand', 'left'], 0],
    ]
    for (const [name, energy, char, expected] of cases) {
      const b = battle(['altaria', ['ふわふわひこう']], ['dragonite', ['ツメできりさく', 'ハリケーンテール']])
      b.use('ふわふわひこう', { energy: [x2('flying')], char: ['stand'] })
      b.use(name, { energy, char })
      expect(120 - b.hp[0], `${name} ${char}`).toBe(expected)
    }
  })

  it('免傷時傷害以外的效果照常生效（招式 #11 そらをとぶ × バブルこうせん）', () => {
    const b = battle(['altaria', ['そらをとぶ']], ['squirtle', ['バブルこうせん']])
    b.use('そらをとぶ', { energy: [x2('flying'), E('flying')], char: ['stand'] })
    expect(b.hp[1]).toBe(80)
    b.use('バブルこうせん', { energy: [x2('water'), E('water')], char: ['stand'] })
    expect(b.hp[0]).toBe(120)
    expect(energyDiceCount(b.state)).toBe(2)
  })

  it('角色骰可能讓招式本身失敗（そらをとぶ 的另一組方向）', () => {
    const b = battle(['altaria', ['そらをとぶ']], ['squirtle', ['みずでっぽう']])
    b.use('そらをとぶ', { energy: [x2('flying'), E('flying')], char: ['back'] })
    expect(b.hp[1]).toBe(120)
    b.use('みずでっぽう', { energy: [E('water')], char: ['left'] })
    expect(b.hp[0]).toBe(120 - 10 - 20) // 沒有免傷，且七夕青鳥弱水
  })

  it('門檻免傷在加上弱點後才判斷（招式 #19、#20 タイラントシールド）', () => {
    const shield = () => {
      const b = battle(['aggron', ['タイラントシールド']], ['mew', ['サイコショット']])
      b.use('タイラントシールド', { energy: [x2('steel'), E('steel')], char: ['stand'] })
      return b
    }
    let b = shield()
    b.use('サイコショット', { energy: [x2('psychic'), E('psychic')], char: ['stand'] })
    expect(b.damageDealt()).toBe(50)
    b = shield()
    b.use('サイコショット', { energy: [x2('psychic'), E('psychic')], char: ['left'] })
    expect(b.damageDealt()).toBe(0)

    const c = battle(['aggron', ['タイラントシールド']], ['lucario', ['オーラづき']])
    c.use('タイラントシールド', { energy: [x2('steel'), E('steel')], char: ['stand'] })
    c.use('オーラづき', { energy: [x2('fighting'), E('fighting')], char: ['handstand'] })
    expect(c.damageDealt()).toBe(50) // 30 + 弱點 20，超過 40 所以照常受傷
  })
})

describe('干擾角色骰', () => {
  it('固定對手的方向（招式 #29 まっさかさま）', () => {
    const b = battle(['gengar', ['まっさかさま']], ['pikachu', ['かじる']])
    b.use('まっさかさま', { energy: [x2('dark')], char: ['stand'] })
    b.use('かじる', { energy: [E('electric')] }) // 不擲骰：方向直接是倒立，追加傷害不成立
    expect(b.events.find((e) => e.type === 'charRoll')).toMatchObject({ face: 'handstand', hit: false, forced: true })
    expect(b.hp[0]).toBe(110)
  })

  it('自己鎖定的方向會延續到下一回合（しそくえんざん）', () => {
    const b = battle(['metagross', ['しそくえんざん']], ['eevee'])
    b.use('しそくえんざん', { energy: [x2('steel')], char: ['back'] })
    b.whiff()
    const next = cards.moves.find((m) => m.id === legalMoves(b.state)[0])
    b.use(next.nameJa, { energy: [x2('steel'), x2('steel'), x2('steel')] })
    expect(b.events.find((e) => e.type === 'charRoll')).toMatchObject({ face: 'back', forced: true })
  })

  it('對手固定方向優先於自己鎖定的方向（招式 #31）', () => {
    const b = battle(['metagross', ['しそくえんざん']], ['gengar', ['まっさかさま']])
    b.use('しそくえんざん', { energy: [x2('steel')], char: ['stand'] })
    b.use('まっさかさま', { energy: [x2('dark')], char: ['stand'] })
    const next = cards.moves.find((m) => m.id === legalMoves(b.state)[0])
    b.use(next.nameJa, { energy: [x2('steel'), x2('steel'), x2('steel')] })
    expect(b.events.find((e) => e.type === 'charRoll').face).toBe('handstand')
  })

  it('不能擲角色骰時，鎖定的方向也無效（招式 #32 かげしばり）', () => {
    const b = battle(['metagross', ['しそくえんざん']], ['gengar', ['かげしばり']])
    b.use('しそくえんざん', { energy: [x2('steel')], char: ['stand'] })
    b.use('かげしばり', { energy: [x2('dark'), E('dark')], char: ['stand'] })
    const next = cards.moves.find((m) => m.id === legalMoves(b.state)[0])
    b.use(next.nameJa, { energy: [x2('steel'), x2('steel'), x2('steel')] })
    expect(b.events.some((e) => e.type === 'charRollBlocked')).toBe(true)
    expect(b.events.some((e) => e.type === 'charRoll')).toBe(false)
    expect(b.damageDealt()).toBe(next.damage ?? 0)
  })

  it('封鎖對手一個招式（くさむすび）', () => {
    const b = battle(['bulbasaur', ['くさむすび']], ['pikachu', ['かじる']])
    b.use('くさむすび', { energy: [x2('grass'), E('grass')], char: ['stand'] })
    expect(b.state.phase).toBe('chooseLock')
    expect(b.state.active).toBe(0)
    b.lock('かじる')
    expect(b.state.active).toBe(1)
    expect(legalMoves(b.state)).not.toContain(moveId('pikachu', 'かじる'))
    b.whiff()
    b.whiff()
    expect(legalMoves(b.state)).toContain(moveId('pikachu', 'かじる')) // 只封一回合
  })

  it('讓對手擲角色骰來決定追加傷害（ファントムトリック）', () => {
    const b = battle(['pikachu'], ['gengar', ['ファントムトリック']])
    b.whiff()
    b.use('ファントムトリック', { energy: [x2('dark'), x2('dark')], char: ['stand', 'handstand', 'front', 'stand'] })
    expect(b.hp[0]).toBe(120 - (10 + 40 + 40))
  })
})

describe('條件式效果', () => {
  it('自己剩餘 HP 的條件（招式 #34 はどうナックル）', () => {
    const b = battle(['lucario', ['はどうナックル']], ['eevee'])
    b.use('はどうナックル', { energy: [x2('fighting')], char: ['stand'] })
    expect(b.damageDealt()).toBe(20 + 20) // HP 120：沒有追加，只有伊布的弱點
    const c = battle(['lucario', ['はどうナックル']], ['eevee'])
    c.state.players[0].hp = 80
    c.use('はどうナックル', { energy: [x2('fighting')], char: ['stand'] })
    expect(c.damageDealt()).toBe(20 + 30 + 20)
  })

  it('上一回合指定招式的能量檢定成功即可，角色骰失敗也算（招式 #35 どくガス → どくどくボンバー）', () => {
    const b = battle(['grimer', ['どくガス', 'どくどくボンバー']], ['pikachu'])
    b.use('どくガス', { energy: [E('dark')], char: ['handstand'] })
    b.whiff()
    b.use('どくどくボンバー', { energy: [x2('dark'), E('dark')], char: ['stand'] })
    expect(b.damageDealt()).toBe(60)
  })

  it('對手最後一次能量檢定失敗就算失敗（招式 #36 エレキラッシュ → いやがらせベノム）', () => {
    const b = battle(['pikachu', ['エレキラッシュ']], ['grimer', ['いやがらせベノム']])
    b.use('エレキラッシュ', { energy: [x2('electric'), E('fire'), E('fire'), E('fire')], char: ['stand'] })
    b.use('いやがらせベノム', { energy: [x2('dark'), x2('dark')], char: ['stand'] })
    expect(b.damageDealt()).toBe(70)
  })

  it('上個對手回合沒受到招式傷害（招式 #21、#22 パワフルスチール）', () => {
    const first = battle(['aggron', ['パワフルスチール']], ['pikachu'])
    first.use('パワフルスチール', { energy: [x2('steel'), E('steel')], char: ['stand'] })
    expect(first.damageDealt()).toBe(20) // 對手還沒進行過回合

    const b = battle(['pikachu'], ['aggron', ['パワフルスチール']])
    b.whiff()
    b.use('パワフルスチール', { energy: [x2('steel'), E('steel')], char: ['stand'] })
    expect(b.damageDealt()).toBe(60)
  })

  it('依擲出的能量數追加傷害（招式 #23 げきりんランページ、#24 ドラゴンバースト）', () => {
    const roll = [E('fire', 'electric'), E('fire', 'electric'), E('fire', 'electric')]
    const b = battle(['pikachu'], ['rayquaza', ['げきりんランページ', 'ドラゴンバースト']])
    b.whiff()
    b.use('げきりんランページ', { energy: roll, char: ['handstand'] })
    expect(b.damageDealt()).toBe(60)
    b.whiff()
    b.use('ドラゴンバースト', { energy: roll, char: ['stand'] })
    expect(b.damageDealt()).toBe(70)
  })

  it('對手擲能量骰，最多的類型數量決定追加傷害（招式 #63 サイコキネシス）', () => {
    const b = battle(['pikachu'], ['mew', ['サイコキネシス']])
    b.whiff()
    b.use('サイコキネシス', {
      energy: [x2('psychic'), E('psychic'), E('fire'), E('grass'), E('fire'), E('water')],
      char: ['stand'],
    })
    expect(b.damageDealt()).toBe(30)
  })

  it('複製對手上一招卡面的傷害（招式 #64、#65 リフレクション）', () => {
    const b = battle(['pikachu', ['かじる']], ['mew', ['リフレクション']])
    b.use('かじる', { energy: [E('electric')], char: ['stand'] })
    expect(b.hp[1]).toBe(80)
    b.use('リフレクション', { energy: [x2('psychic'), x2('psychic')], char: ['stand'] })
    expect(b.damageDealt()).toBe(20) // 卡面 10 × 2，不含かじる的追加傷害

    const c = battle(['pikachu', ['アイアンテール']], ['mew', ['リフレクション']])
    c.use('アイアンテール', { energy: [E('steel')], char: ['stand'] })
    c.use('リフレクション', { energy: [x2('psychic'), x2('psychic')], char: ['back'] })
    expect(c.damageDealt()).toBe(10) // 卡面 20，再扣アイアンテール的減傷 10
  })

  it('依方向造成不同的固定傷害（はねまわる）', () => {
    for (const [char, expected] of [['stand', 70], ['front', 40], ['right', 20]]) {
      const b = battle(['pikachu'], ['eevee', ['はねまわる']])
      b.whiff()
      b.use('はねまわる', { energy: [x2('flying'), E('flying')], char: [char] })
      expect(b.damageDealt()).toBe(expected)
    }
  })

  it('取消招式對自己的傷害（だいばくはつ）', () => {
    const energy = [E('fire', 'water'), E('fire', 'water'), E('fire')]
    const safe = battle(['eevee'], ['metagross', ['だいばくはつ']])
    safe.whiff()
    safe.use('だいばくはつ', { energy, char: ['stand'] })
    expect(safe.hp).toEqual([20, 120])

    // 招式 #33：沒取消時自己受 120，雙方同時歸零由使用者落敗
    const boom = battle(['eevee'], ['metagross', ['だいばくはつ']])
    boom.whiff()
    boom.state.players[0].hp = 100
    boom.use('だいばくはつ', { energy, char: ['left'] })
    expect(boom.state.winner).toBe(0)
  })
})

describe('擲到失敗為止', () => {
  it('每成功一次追加一次傷害（招式 #44 サンダーチェイン）', () => {
    const b = battle(['eevee'], ['zapdos', ['サンダーチェイン']])
    b.whiff()
    b.use('サンダーチェイン', { energy: [x2('electric'), x2('electric')], char: ['stand', 'back', 'left'] })
    expect(b.damageDealt()).toBe(30 + 30 + 30)
  })

  it('方向被固定成成功方向時，擲到足以擊倒對手為止（招式 #45 ころばす × サンダーチェイン）', () => {
    const b = battle(['sableye', ['ころばす']], ['zapdos', ['サンダーチェイン']])
    b.use('ころばす', { energy: [x2('dark')], char: ['stand'] })
    b.use('サンダーチェイン', { energy: [x2('electric'), x2('electric')] })
    expect(b.state.winner).toBe(1)
    expect(b.hp[0]).toBeLessThanOrEqual(0)
  })
})

describe('重擲角色骰（チャンスタックル）', () => {
  const start = (char) => {
    const b = battle(['chansey', ['チャンスタックル', 'はたく']], ['altaria', ['ふわふわひこう']])
    b.use('チャンスタックル', { energy: [x2('flying')], char: [char] })
    return b
  }

  it('下一個自己回合可以重擲 1 次，重擲後以新的方向結算（招式 #10）', () => {
    const b = start('left')
    b.use('ふわふわひこう', { energy: [x2('flying')], char: ['stand'] })
    b.use('はたく', { energy: [x2('flying'), E('fire')], char: ['left'] })
    // 還沒結算：停下來等玩家決定要不要重擲
    expect(b.state.pending).toMatchObject({ kind: 'rerollChar', player: 0, left: 1 })
    expect(b.damageDealt()).toBe(0)
    b.act({ type: 'reroll' }, { char: ['back'] })
    // 原本的左橫躺會被ふわふわひこう免傷；重擲成仰躺後照常造成 20
    expect(b.damageDealt()).toBe(20)
    expect(b.state.active).toBe(1)
  })

  it('可以選擇不重擲（招式 #12）', () => {
    const b = start('left')
    b.whiff()
    b.use('はたく', { energy: [x2('flying'), E('fire')], char: ['stand'] })
    b.act({ type: 'keepRoll' })
    expect(b.damageDealt()).toBe(20 + 40)
  })

  it('角色骰成功時改為可重擲 2 次，重擲一次後可以不再重擲（招式 #13）', () => {
    const b = start('stand')
    b.whiff()
    b.use('はたく', { energy: [x2('flying'), E('fire')], char: ['left'] })
    expect(b.state.pending.left).toBe(2)
    b.act({ type: 'reroll' }, { char: ['front'] })
    expect(b.state.pending).toMatchObject({ kind: 'rerollChar', left: 1 })
    b.act({ type: 'keepRoll' })
    expect(b.damageDealt()).toBe(20)
    expect(b.state.pending).toBeNull()
  })

  it('方向被對手固定時不會詢問重擲（招式 #14）', () => {
    const b = battle(['chansey', ['チャンスタックル', 'はたく']], ['gengar', ['まっさかさま']])
    b.use('チャンスタックル', { energy: [x2('flying')], char: ['left'] })
    b.use('まっさかさま', { energy: [x2('dark')], char: ['stand'] })
    b.use('はたく', { energy: [x2('flying'), E('fire')] })
    expect(b.state.pending).toBeNull()
    expect(b.events.find((e) => e.type === 'charRoll').face).toBe('handstand')
  })

  it('重擲的權利只有下一個自己回合有效', () => {
    const b = start('left')
    b.whiff()
    b.use('はたく', { energy: [E('fire')] }) // 這一回合能量檢定失敗，沒機會用到重擲
    b.whiff()
    b.use('チャンスタックル', { energy: [x2('flying'), E('fire')], char: ['left'] })
    expect(b.state.pending).toBeNull()
  })
})

describe('要對手重擲能量骰（ほりかえす、ジュエルフラッシュ）', () => {
  it('由使用招式的一方指定，重擲後才做能量檢定', () => {
    const b = battle(['sableye', ['ほりかえす']], ['pikachu', ['かじる']])
    b.use('ほりかえす', { energy: [x2('dark')], char: ['stand'] })
    b.use('かじる', { energy: [E('electric'), E('fire'), E('fire')] })
    expect(b.state.pending).toMatchObject({ kind: 'rerollEnergy', player: 0, count: 1 })
    expect(deciderOf(b.state)).toBe(0)
    expect(b.events.find((e) => e.type === 'energyRoll').success).toBeNull()
    // 選錯數量會被擋下
    expect(() => b.act({ type: 'rerollEnergy', dice: [0, 1] })).toThrow(RuleError)
    b.act({ type: 'rerollEnergy', dice: [0] }, { energy: [E('fire')] })
    const roll = b.events.find((e) => e.type === 'energyRoll')
    expect(roll).toMatchObject({ success: false, rerolled: [0] })
    expect(b.hp[0]).toBe(120)
    expect(b.state.active).toBe(0)
  })

  it('對手的招式就算本來就失敗，也一定要重擲（招式 #16）', () => {
    const b = battle(['sableye', ['ほりかえす']], ['pikachu', ['かじる']])
    b.use('ほりかえす', { energy: [x2('dark')], char: ['stand'] })
    b.use('かじる', { energy: [E('fire'), E('fire'), E('fire')] })
    expect(b.state.pending?.kind).toBe('rerollEnergy')
    b.act({ type: 'rerollEnergy', dice: [2] }, { energy: [E('electric')], char: ['left'] })
    expect(b.damageDealt()).toBe(10) // 重擲後反而成功
  })

  it('骰數不夠時，能擲幾顆就重擲幾顆（招式 #18）', () => {
    const b = battle(['sableye', ['ジュエルフラッシュ']], ['pikachu', ['かじる']])
    b.use('ジュエルフラッシュ', { energy: [x2('dark'), x2('dark')], char: ['stand'] })
    b.state.players[1].current.energyDelta = -2
    b.use('かじる', { energy: [E('electric')] })
    expect(b.state.pending).toMatchObject({ kind: 'rerollEnergy', count: 1 })
    b.act({ type: 'rerollEnergy', dice: [0] }, { energy: [E('electric')], char: ['left'] })
    expect(b.damageDealt()).toBe(10)
  })
})

describe('指定對手的招式（そそのかす）', () => {
  it('下一個對手回合的招式由自己選，但不能選對手上一回合用過的（招式 #15）', () => {
    const b = battle(['pikachu', ['かじる', 'でんきショック']], ['sableye', ['そそのかす']])
    b.use('かじる', { energy: [E('electric')], char: ['left'] })
    b.use('そそのかす', { energy: [x2('dark'), E('dark')], char: ['stand'] })
    expect(b.state.active).toBe(0)
    expect(b.state.pending).toMatchObject({ kind: 'pickOpponentMove', player: 1 })
    // 皮卡丘自己不能選
    expect(() => applyAction(db, b.state, { type: 'useMove', player: 0, moveId: moveId('pikachu', 'でんきショック') }, createRoller(() => 0))).toThrow(RuleError)
    expect(() => b.act({ type: 'pickOpponentMove', moveId: moveId('pikachu', 'かじる') })).toThrow(RuleError)
    b.act({ type: 'pickOpponentMove', moveId: moveId('pikachu', 'でんきショック') }, { energy: [x2('electric'), E('fire'), E('fire')], char: ['handstand'] })
    expect(b.events.find((e) => e.type === 'moveChosen')).toMatchObject({ player: 0, chosenBy: 1 })
    expect(b.damageDealt()).toBe(10)
    expect(b.state.active).toBe(1)
    b.whiff()
    expect(b.state.pending).toBeNull() // 只影響一個回合
  })
})

describe('更換晶片（へんげぎり）', () => {
  const start = () => {
    const b = battle(['greninja', ['へんげぎり']], ['pikachu'])
    b.use('へんげぎり', { energy: [x2('water')], char: ['stand'] })
    return b
  }

  it('可以換 1 顆能量骰的晶片，固定面不變（基本 #43）', () => {
    const b = start()
    expect(b.state.pending).toMatchObject({ kind: 'swapChips', player: 0, count: 1 })
    b.act({ type: 'swapChips', changes: [{ die: 1, single: ['water', 'water'], double: [['water', 'water'], ['water', 'dark']] }] })
    expect(b.state.players[0].dice[1]).toEqual({ fixed: DIE.fixed, single: ['water', 'water'], double: [['water', 'water'], ['water', 'dark']] })
    expect(b.state.players[0].dice[0]).toEqual(DIE)
    expect(b.state.active).toBe(1)
  })

  it('可以一片都不換（招式 #26），也不能超過指定的顆數或放進不存在的能量', () => {
    const chip = { single: ['water', 'water'], double: [['water', 'water'], ['water', 'water']] }
    const b = start()
    expect(() => b.act({ type: 'swapChips', changes: [{ die: 0, ...chip }, { die: 1, ...chip }] })).toThrow(RuleError)
    expect(() => b.act({ type: 'swapChips', changes: [{ die: 0, ...chip, single: ['dragon', 'water'] }] })).toThrow(RuleError)
    b.act({ type: 'swapChips', changes: [] })
    expect(b.state.players[0].dice).toEqual(DICE)
    expect(b.state.active).toBe(1)
  })
})

describe('進化', () => {
  const EVO = '進化チャンス！'
  const EXTRA = { fixed: ['grass', 'dark'], single: ['grass', 'grass'], double: [['grass', 'grass'], ['grass', 'grass']] }
  /** 妙蛙種子一路可以進化到妙蛙花的配置 */
  const bulbasaurLine = (upTo = 'venusaur') => {
    const stages = [{ pokemonId: 'ivysaur', moves: cards.moves.filter((m) => m.pokemon === 'ivysaur').map((m) => m.id) }]
    if (upTo === 'venusaur') stages.push({ pokemonId: 'venusaur', moves: cards.moves.filter((m) => m.pokemon === 'venusaur').slice(0, 4).map((m) => m.id) })
    // 只到妙蛙草時不能帶妙蛙草的「進化チャンス！」；牠只有 4 張卡，所以這個情況只用在檢查會被擋下
    return { ...loadout('bulbasaur', [EVO, 'ひっかける', 'つるのムチ']), stages, extraDice: stages.map(() => EXTRA) }
  }

  it('帶了「進化チャンス！」就要準備好下一個階段；進化後的寶可夢不能直接上場（基本 #48）', () => {
    const other = loadout('pikachu')
    const line = bulbasaurLine()
    expect(() => createBattle(db, { players: [line, other] })).not.toThrow()
    expect(() => createBattle(db, { players: [{ ...line, stages: [], extraDice: [] }, other] })).toThrow(/必須準備/)
    // 妙蛙草自己也有「進化チャンス！」，所以只準備到妙蛙草不夠
    expect(() => createBattle(db, { players: [bulbasaurLine('ivysaur'), other] })).toThrow(/必須準備/)
    expect(() => createBattle(db, { players: [{ ...line, extraDice: [EXTRA] }, other] })).toThrow(/追加/)
    expect(() => createBattle(db, { players: [{ ...line, stages: [line.stages[1], line.stages[0]] }, other] })).toThrow(RuleError)
    expect(() => createBattle(db, { players: [{ pokemonId: 'ivysaur', moves: line.stages[0].moves, dice: DICE }, other] })).toThrow(/進化後/)
    // 沒帶「進化チャンス！」卻準備了進化階段也不行
    expect(() => createBattle(db, { players: [{ ...loadout('bulbasaur'), stages: line.stages, extraDice: line.extraDice }, other] })).toThrow(RuleError)
  })

  it('第一回合就能進化；進化後 HP +30、能量骰變 4 顆、換成下一階段的招式卡（基本 #45）', () => {
    const b = battle(bulbasaurLine(), ['pikachu'])
    const events = b.use(EVO, { evo: [true], char: ['left'] })
    // 不擲能量骰
    expect(events.some((e) => e.type === 'energyRoll')).toBe(false)
    expect(events.find((e) => e.type === 'moveChosen')).toMatchObject({ evolution: true, diceCount: 0 })
    expect(events.find((e) => e.type === 'evolved')).toMatchObject({ from: 'bulbasaur', to: 'ivysaur', hp: 150, maxHp: 150, dice: 4 })
    const me = b.state.players[0]
    expect(me).toMatchObject({ pokemonId: 'ivysaur', hp: 150, maxHp: 150 })
    expect(me.dice).toHaveLength(4)
    expect(me.moves.map((id) => db.moves.get(id).pokemon)).toEqual(Array(4).fill('ivysaur'))
    expect(b.state.active).toBe(1)
    b.whiff()
    expect(energyDiceCount(b.state)).toBe(4)
    // 進化成功後的下一個自己回合不能接著用妙蛙草的「進化チャンス！」（基本 #46）
    expect(legalMoves(b.state).map((id) => db.moves.get(id).nameJa)).not.toContain(EVO)
  })

  it('受過傷再進化：目前 HP 加 30，不超過新的上限', () => {
    const b = battle(bulbasaurLine(), ['pikachu'])
    b.state.players[0].hp = 50
    b.use(EVO, { evo: [true], char: ['left'] })
    expect(b.state.players[0]).toMatchObject({ hp: 80, maxHp: 150 })
  })

  it('進化骰失敗就維持原樣；角色骰站立時再進行一次自己的回合，而且不能再選同一招', () => {
    const b = battle(bulbasaurLine(), ['pikachu'])
    const events = b.use(EVO, { evo: [false], char: ['stand'] })
    expect(events.some((e) => e.type === 'evolutionFailed')).toBe(true)
    expect(events.some((e) => e.type === 'extraTurn')).toBe(true)
    expect(b.state.players[0].pokemonId).toBe('bulbasaur')
    expect(b.state.active).toBe(0)
    expect(b.state.turn).toBe(2)
    expect(legalMoves(b.state)).not.toContain(moveId('bulbasaur', EVO))
    // 額外的回合已經不是第一回合，擲 3 顆
    expect(energyDiceCount(b.state)).toBe(3)
  })

  it('進化成功又站立：以進化後的型態再行動一次，但不能接著用下一階段的「進化チャンス！」（基本 #46）', () => {
    const b = battle(bulbasaurLine(), ['pikachu'])
    b.use(EVO, { evo: [true], char: ['stand'] })
    expect(b.state.active).toBe(0)
    expect(b.state.players[0].pokemonId).toBe('ivysaur')
    const names = legalMoves(b.state).map((id) => db.moves.get(id).nameJa)
    expect(names).not.toContain(EVO)
    expect(names).toHaveLength(3)
    expect(() => b.use(EVO, { evo: [true], char: ['left'] })).toThrow(RuleError)
  })

  it('額外回合時，對手上一回合設下的減傷已經失效（招式 #2 シェルアタック）', () => {
    const b = battle(['squirtle', ['シェルアタック']], bulbasaurLine())
    b.use('シェルアタック', { energy: [x2('water'), E('water')], char: ['stand'] })
    b.use(EVO, { evo: [false], char: ['stand'] })
    expect(b.state.active).toBe(1)
    b.use('ひっかける', { energy: [E('grass')], char: ['handstand'] })
    expect(b.damageDealt()).toBe(10)
  })

  it('對手的效果讓招式失敗時，進化骰成功也不能進化（招式 #1、#4）', () => {
    const b = battle(['pikachu'], bulbasaurLine())
    b.whiff()
    b.state.players[1].current.failOnFaces = ['handstand', 'front']
    const events = b.use(EVO, { evo: [true], char: ['front'] })
    expect(events.some((e) => e.type === 'evolved')).toBe(false)
    expect(events.find((e) => e.type === 'moveFailed')).toMatchObject({ reason: 'charDice' })
    expect(b.state.players[1].pokemonId).toBe('bulbasaur')
    expect(b.state.active).toBe(0)
  })

  it('進化失敗不算能量檢定失敗（招式 #37 いやがらせベノム）', () => {
    const b = battle(bulbasaurLine(), ['grimer', ['いやがらせベノム']])
    b.use(EVO, { evo: [false], char: ['left'] })
    b.use('いやがらせベノム', { energy: [x2('dark'), x2('dark')], char: ['stand'] })
    expect(b.damageDealt()).toBe(20)
  })

  it('可以封鎖對手的「進化チャンス！」（招式 #3）', () => {
    const b = battle(['mew', ['メモリースキップ']], bulbasaurLine())
    b.use('メモリースキップ', { energy: [x2('psychic')], char: ['stand'] })
    b.lock(EVO)
    expect(legalMoves(b.state)).not.toContain(moveId('bulbasaur', EVO))
  })

  it('進化兩次到最終型態：HP 上限 180、能量骰 5 顆，多擲時從 5 顆裡追加（招式 #5）', () => {
    const b = battle(bulbasaurLine(), ['pikachu'])
    b.use(EVO, { evo: [true], char: ['left'] })
    b.whiff()
    b.whiff() // 上一回合用過「進化チャンス！」，這回合先用別的
    b.whiff()
    b.use(EVO, { evo: [true], char: ['left'] })
    const me = b.state.players[0]
    expect(me).toMatchObject({ pokemonId: 'venusaur', hp: 180, maxHp: 180 })
    expect(me.dice).toHaveLength(5)
    expect(me.stages).toEqual([])
    expect(me.extraDice).toEqual([])
    b.whiff()
    expect(energyDiceCount(b.state)).toBe(5)
    // 再多 2 顆：先擲完 5 顆，再從中選 2 顆追加
    b.state.players[0].current.energyDelta = 2
    const id = legalMoves(b.state)[0]
    const empty = { energy: () => [], char: () => 'left', evolution: () => false }
    const first = applyAction(db, b.state, { type: 'useMove', player: 0, moveId: id }, empty)
    expect(first.events.find((e) => e.type === 'energyRoll').rolls).toHaveLength(5)
    expect(first.state.pending).toEqual({ kind: 'extraEnergy', player: 0, count: 2 })
    // 同一顆不能選兩次
    expect(() => applyAction(db, first.state, { type: 'extraEnergy', player: 0, dice: [4, 4] }, empty)).toThrow(RuleError)
    const second = applyAction(db, first.state, { type: 'extraEnergy', player: 0, dice: [4, 1] }, empty)
    const roll = second.events.find((e) => e.type === 'energyRoll')
    expect(roll.rolls).toHaveLength(7)
    expect(roll.rolls.slice(5).map((r) => r.die)).toEqual([4, 1])
  })

  it('進化骰 6 面中有 4 面成功', () => {
    const at = (x) => createRoller(() => x).evolution()
    expect(at(0)).toBe(true)
    expect(at(0.66)).toBe(true)
    expect(at(0.67)).toBe(false)
    expect(at(0.99)).toBe(false)
  })
})

describe('對戰準備的檢查', () => {
  const ok = () => [loadout('pikachu'), loadout('eevee')]

  it('招式必須是 4 張、不重複、屬於該寶可夢（基本 #15、#16、#21）', () => {
    const [a, b] = ok()
    expect(() => createBattle(db, { players: [{ ...a, moves: a.moves.slice(0, 3) }, b] })).toThrow(RuleError)
    expect(() => createBattle(db, { players: [{ ...a, moves: [a.moves[0], a.moves[0], a.moves[1], a.moves[2]] }, b] })).toThrow(RuleError)
    expect(() => createBattle(db, { players: [{ ...a, moves: [...a.moves.slice(0, 3), b.moves[0]] }, b] })).toThrow(RuleError)
  })

  it('全部 235 張招式卡引擎都能結算', () => {
    expect(cards.moves.filter((m) => !isMoveSupported(m)).map((m) => m.nameJa)).toEqual([])
  })

  it('能量骰的構成必須合法', () => {
    expect(() => validateDie(DIE)).not.toThrow()
    // 固定面：凸面只有草火水雷鋼，凹面只有惡鬥超空
    expect(() => validateDie({ ...DIE, fixed: ['fire', 'fire'] })).toThrow(RuleError)
    expect(() => validateDie({ ...DIE, fixed: ['fire', 'water'] })).toThrow(RuleError)
    expect(() => validateDie({ ...DIE, fixed: ['dark', 'fire'] })).toThrow(RuleError)
    expect(() => validateDie({ ...DIE, fixed: ['steel', 'flying'] })).not.toThrow()
    expect(() => validateDie({ ...DIE, single: ['dragon', 'fire'] })).toThrow(RuleError)
    expect(() => validateDie({ ...DIE, double: [['fire'], ['fire', 'water']] })).toThrow(RuleError)
    const [a, b] = ok()
    expect(() => createBattle(db, { players: [{ ...a, dice: [DIE, DIE] }, b] })).toThrow(RuleError)
  })

  it('不是自己的回合不能行動，狀態也不會被動到', () => {
    const b = battle(['pikachu'], ['eevee'])
    const before = JSON.stringify(b.state)
    const roller = createRoller(() => 0)
    expect(() => applyAction(db, b.state, { type: 'useMove', player: 1, moveId: b.state.players[1].moves[0] }, roller)).toThrow(RuleError)
    applyAction(db, b.state, { type: 'useMove', player: 0, moveId: b.state.players[0].moves[0] }, roller)
    expect(JSON.stringify(b.state)).toBe(before)
  })

  it('第一批（啟程套組）11 隻寶可夢的 77 張招式全部已支援', () => {
    const first = cards.moves.filter((m) => m.firstBatch)
    expect(first).toHaveLength(77)
    expect(first.filter((m) => !isMoveSupported(m)).map((m) => m.nameJa)).toEqual([])
  })
})

describe('隨機對戰', () => {
  // 固定種子的亂數，測試結果可重現
  const seeded = (seed) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }

  it('第一批任兩隻寶可夢隨機對打都能正常打完', () => {
    const rng = seeded(20261206)
    const roller = createRoller(rng)
    const pick = (list) => list[Math.floor(rng() * list.length)]
    const firstBatch = cards.pokemon.filter((p) => p.firstBatch)
    const randomDie = () => {
      const t = () => pick(['grass', 'fire', 'water', 'electric', 'psychic', 'fighting', 'dark', 'steel', 'flying'])
      return { fixed: [pick(CONVEX_TYPES), pick(CONCAVE_TYPES)], single: [t(), t()], double: [[t(), t()], [t(), t()]] }
    }
    // 配一顆大部分面都是主要能量的骰子，招式才打得出來
    const focusedDie = (type) => {
      const die = randomDie()
      die.fixed[CONVEX_TYPES.includes(type) ? 0 : 1] = type
      die.single = [type, type]
      die.double = [[type, type], [type, type]]
      return die
    }
    const mainEnergy = (p) => {
      const tally = {}
      for (const m of cards.moves) {
        if (m.pokemon !== p.id || !m.firstBatch) continue
        for (const c of m.cost) if (c !== 'normal') tally[c] = (tally[c] || 0) + 1
      }
      return Object.entries(tally).sort((x, y) => y[1] - x[1])[0][0]
    }

    let finished = 0
    for (const a of firstBatch) {
      for (const b of firstBatch) {
        const side = (p) => {
          const pool = cards.moves.filter((m) => m.pokemon === p.id && m.firstBatch).map((m) => m.id)
          const moves = []
          while (moves.length < 4) moves.push(pool.splice(Math.floor(rng() * pool.length), 1)[0])
          const type = mainEnergy(p)
          return { pokemonId: p.id, moves, dice: [focusedDie(type), focusedDie(type), randomDie()] }
        }
        let state = createBattle(db, { players: [side(a), side(b)], firstPlayer: rng() < 0.5 ? 0 : 1 })
        for (let step = 0; step < 400 && state.phase !== 'finished'; step++) {
          const player = state.active
          const action = state.phase === 'chooseLock'
            ? { type: 'lockMove', player, moveId: pick(state.players[1 - player].moves) }
            : state.pending?.kind === 'extraEnergy'
              ? { type: 'extraEnergy', player, dice: Array.from({ length: state.pending.count }, (_, k) => k % 3) }
              : { type: 'useMove', player, moveId: pick(legalMoves(state)) }
          if (action.type === 'useMove') expect(legalMoves(state).length, '一定有招式可選').toBeGreaterThanOrEqual(2)
          state = applyAction(db, state, action, roller).state
          for (const p of state.players) expect(p.hp).toBeLessThanOrEqual(p.maxHp)
        }
        if (state.phase === 'finished') {
          finished++
          expect(state.players[1 - state.winner].hp).toBeLessThanOrEqual(0)
        }
      }
    }
    expect(finished).toBe(firstBatch.length ** 2)
  })
})
