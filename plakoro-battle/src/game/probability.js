// 配骰與選招時顯示的機率。角色骰各方向的機率官方未公布，預設六面平均，可在模擬設定調整權重。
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

/**
 * 角色骰落在某一組效果的機率。
 * @param {string[]} faces
 * @param {Record<string, number>} [weights] 各方向的權重；不給就當六面平均
 */
export function faceGroupRate(faces, weights) {
  if (!weights) return faces.length / FACES.length
  const total = FACES.reduce((s, f) => s + (weights[f] ?? 0), 0)
  return total > 0 ? faces.reduce((s, f) => s + (weights[f] ?? 0), 0) / total : 0
}

const DAMAGE_KINDS = new Set(['damage', 'damageFixed', 'damagePerSuccess'])
const flatDamage = (effects) => effects.reduce((s, e) => s + (DAMAGE_KINDS.has(e.kind) && !e.condition ? e.amount : 0), 0)

/**
 * 一張招式卡的期望值。期望傷害只算卡面上固定的數字（招式傷害 + 各組角色骰的追加傷害），
 * 不含條件式、依擲骰結果變動、以及下一回合才生效的效果。
 */
export function moveExpectation(move, dice, weights) {
  const energy = energySuccessRate(dice, move.cost)
  const rolls = move.baseEffects.find((e) => e.kind === 'diceRolls')?.count ?? 1
  // 會讓招式失敗的那一組方向：出現時連招式傷害都沒有
  const failRate = move.dice.filter((g) => g.effects.some((e) => e.kind === 'fail')).reduce((s, g) => s + faceGroupRate(g.faces, weights), 0)
  const bonus = move.dice.reduce((s, g) => s + faceGroupRate(g.faces, weights) * flatDamage(g.effects), 0) * rolls
  const base = (move.damage ?? 0) + flatDamage(move.baseEffects)
  return {
    energy,
    // 「命中」指落在任何一組有效果的方向（不含會讓招式失敗的那一組）
    char: move.dice.filter((g) => !g.effects.some((e) => e.kind === 'fail')).reduce((s, g) => s + faceGroupRate(g.faces, weights), 0),
    damage: energy * (base * (1 - failRate) + bonus),
  }
}
