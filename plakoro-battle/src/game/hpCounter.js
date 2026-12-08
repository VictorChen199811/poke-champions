// HP 計數頁的狀態：雙方的寶可夢、HP 上限與目前 HP，加上可以復原的操作紀錄。
// 每個函式都回傳新的狀態，不改傳進來的物件。

export const DEFAULT_HP = 120
export const MAX_HISTORY = 50
const HP_LIMIT = 999

const side = (max = DEFAULT_HP, pokemonId = null) => ({ pokemonId, max, hp: max })
export const createHpState = () => ({ sides: [side(), side()], history: [], facing: true })

const snapshot = (state) => state.sides.map((s) => ({ ...s }))
const withHistory = (state, sides) => ({ ...state, sides, history: [...state.history, snapshot(state)].slice(-MAX_HISTORY) })
const validSide = (s) => s && Number.isInteger(s.max) && s.max > 0 && s.max <= HP_LIMIT
  && Number.isInteger(s.hp) && s.hp >= 0 && s.hp <= s.max
  && (s.pokemonId === null || typeof s.pokemonId === 'string')

/** 讀回存起來的狀態；壞掉就重新開始 */
export function parseHpState(json) {
  try {
    const v = JSON.parse(json)
    if (!Array.isArray(v?.sides) || v.sides.length !== 2 || !v.sides.every(validSide)) return createHpState()
    const history = Array.isArray(v.history) ? v.history.filter((h) => Array.isArray(h) && h.length === 2 && h.every(validSide)).slice(-MAX_HISTORY) : []
    return { sides: v.sides.map((s) => ({ pokemonId: s.pokemonId, max: s.max, hp: s.hp })), history, facing: v.facing !== false }
  } catch {
    return createHpState()
  }
}

/** 扣血（delta 為負）或回復（為正）；HP 在 0 到上限之間，沒有變化就不留紀錄 */
export function applyHp(state, index, delta) {
  const cur = state.sides[index]
  const hp = Math.max(0, Math.min(cur.max, cur.hp + delta))
  if (hp === cur.hp) return state
  return withHistory(state, state.sides.map((s, i) => (i === index ? { ...s, hp } : { ...s })))
}

/**
 * 換寶可夢：上限改成牠角色卡上的 HP。
 * 還沒受傷（HP 是滿的）就補滿到新上限；對戰中途換（例如進化）保留目前 HP，超過新上限才往下修。
 */
export function setPokemon(state, index, pokemonId, max) {
  const cur = state.sides[index]
  const hp = cur.hp === cur.max ? max : Math.min(cur.hp, max)
  return withHistory(state, state.sides.map((s, i) => (i === index ? { pokemonId, max, hp } : { ...s })))
}

/** 重新開始：寶可夢不變，雙方回到上限 */
export function resetHp(state) {
  return withHistory(state, state.sides.map((s) => ({ ...s, hp: s.max })))
}

/** 復原上一步 */
export function undoHp(state) {
  if (!state.history.length) return state
  const history = state.history.slice(0, -1)
  return { ...state, sides: state.history[state.history.length - 1].map((s) => ({ ...s })), history }
}
