// 模擬設定：角色骰各方向的機率權重（百分比）。官方未公布實際機率，預設六面平均。
// 全站共用同一份設定，招式卡上的機率、期望值與對戰擲骰都依它計算；設定存在瀏覽器裡。
import { reactive, watch } from 'vue'
import { FACES } from '../engine/engine.js'

const STORAGE_KEY = 'plakoro-char-weights-v1'
export const DEFAULT_WEIGHTS = { stand: 17, handstand: 17, back: 17, front: 17, left: 16, right: 16 }

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (saved && FACES.every((f) => Number.isInteger(saved[f]) && saved[f] >= 0 && saved[f] <= 100)) {
      return Object.fromEntries(FACES.map((f) => [f, saved[f]]))
    }
  } catch {
    // 讀不到就用預設值
  }
  return { ...DEFAULT_WEIGHTS }
}

export const charWeights = reactive(load())
export const weightTotal = () => FACES.reduce((s, f) => s + charWeights[f], 0)
export const resetWeights = () => Object.assign(charWeights, DEFAULT_WEIGHTS)
export function adjustWeight(face, delta) {
  charWeights[face] = Math.max(0, Math.min(100, charWeights[face] + delta))
}

watch(charWeights, (w) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(w))
  } catch {
    // 記不住也不影響使用
  }
})
