// 連線版的「對戰來源」：介面和本機版（battleSource.js）一樣，畫面不用知道對手是電腦還是真人。
//
// 規則與擲骰都在伺服器。這裡只做兩件事：
//   submit(action)  把自己的動作送給伺服器
//   receive(pub)    收到房間的新資料時，把新的一步交給畫面播放
//
// 不直接依賴 Firebase：送出動作的方式由外面傳進來（send），測試時可以換成記憶體裡的假伺服器。

/**
 * @param {{ seat: 0 | 1, pub: object, send: (action: object) => Promise<void> }} options
 *   pub 是建立當下的房間資料（必須已經開戰）
 */
export function createOnlineBattleSource({ seat, pub, send }) {
  let state = pub.state
  let lastNo = pub.batch.no
  // 剛開戰時從頭播；中途才進來（重新整理、斷線重連）就直接顯示目前的局面
  let opening = pub.batch
  let disposed = false
  const listeners = new Set()
  const emit = (batch) => {
    for (const fn of [...listeners]) fn(batch)
  }

  return {
    you: seat,
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    start() {
      const { no, events, actor } = opening
      // 只有最近一步可以重播；更早的已經拿不到了
      emit(no === 0 ? { state, events: [], actor: null } : { state, events, actor })
    },
    /** 房間資料更新時呼叫 */
    receive(next) {
      if (disposed || !next?.state || !next.batch || next.batch.no <= lastNo) return
      const contiguous = next.batch.no === lastNo + 1
      state = next.state
      lastNo = next.batch.no
      // 中間漏了幾步（斷線期間）：不播動畫，直接跳到最新的局面
      emit({ state, events: contiguous ? next.batch.events : [], actor: next.batch.actor })
    },
    async submit(action) {
      if (disposed) throw new Error('對戰已關閉')
      await send(action)
    },
    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}
