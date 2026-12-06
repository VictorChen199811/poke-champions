// 配骰與選招時顯示的機率。角色骰各方向的機率官方未公布，一律以六面平均計算。
import { dieFaces, checkCost, FACES } from '../engine/engine.js'

/**
 * 能量檢定成功率：把每顆骰的 6 個面全部列舉（最多 6^5 種）。
 * @param {object[]} dice 這次要擲的能量骰（已含追加重擲的那幾顆）
 * @param {string[]} cost 招式的能量消耗
 */
export function energySuccessRate(dice, cost) {
  if (!dice.length) return 0
  const faces = dice.map(dieFaces)
  let success = 0
  let total = 0
  const walk = (i, energies) => {
    if (i === faces.length) {
      total++
      if (checkCost(cost, energies)) success++
      return
    }
    for (const face of faces[i]) walk(i + 1, energies.concat(face))
  }
  walk(0, [])
  return success / total
}

/** 角色骰落在某一組效果的機率 */
export const faceGroupRate = (faces) => faces.length / FACES.length
