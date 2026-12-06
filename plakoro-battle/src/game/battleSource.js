// 「對戰來源」：畫面與規則之間唯一的一層。
//
// 畫面只做兩件事：submit(動作) 與 subscribe(收到新的狀態與事件)。
// 這裡是本機版（PVE）：在瀏覽器裡跑引擎，對手由電腦出招。
// 之後的連線版（PVP）會提供同樣的介面，改由伺服器跑引擎與擲骰，畫面不需要改。
//
// 介面：
//   you                          自己是哪一位玩家（0 或 1）
//   getState()                   目前的對戰狀態
//   subscribe(fn) → unsubscribe  fn({ state, events, actor })；actor 是做出這個動作的玩家，開場為 null
//   submit(action) → Promise     送出自己的動作；不合法時 reject（RuleError）
//   dispose()                    離開對戰

import { createBattle, applyAction, createRoller, deciderOf } from '../engine/index.js'
import { chooseAiAction } from './ai.js'

/**
 * @param {{ setup: object, you?: 0 | 1, level?: 'easy' | 'normal' | 'hard', roller?: object, rng?: () => number }} options
 */
export function createLocalBattleSource({ setup, you = 0, level = 'normal', roller, rng = Math.random, charWeights }) {
  const dice = roller ?? createRoller(rng, charWeights)
  let state = createBattle(setup)
  let disposed = false
  const listeners = new Set()

  const emit = (events, actor) => {
    for (const fn of [...listeners]) fn({ state, events, actor })
  }

  const step = (action) => {
    const result = applyAction(state, action, dice)
    state = result.state
    emit(result.events, action.player)
  }

  // 輪到電腦做決定時一路處理，直到換玩家決定或分出勝負。畫面自己排隊播放，這裡不需要計時。
  // 「輪到誰決定」不一定是行動方：例如要對手重擲能量骰時，是由非行動方來選。
  const runOpponent = () => {
    while (!disposed && state.phase !== 'finished' && deciderOf(state) !== you) {
      step(chooseAiAction(state, level, rng, charWeights))
    }
  }

  return {
    you,
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    /** 訂閱之後呼叫：送出開場狀態，若電腦先攻就讓它先出招 */
    start() {
      emit([], null)
      runOpponent()
    },
    async submit(action) {
      if (disposed) throw new Error('對戰已關閉')
      step({ ...action, player: you })
      runOpponent()
    },
    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}
