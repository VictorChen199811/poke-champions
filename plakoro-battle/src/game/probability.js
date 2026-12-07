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
 * 多擲時的能量檢定成功率：先把 dice 全部擲一次，看過結果後再選 extra 顆重擲，
 * 每一種第一次的結果都假設玩家會選成功率最高的那幾顆。
 * 組合太多（進化後骰子變多又多擲很多顆）時改用估計：當成一開始就決定好多擲對這招最有利的骰子。
 */
export function energySuccessRateWithExtra(dice, cost, extra) {
  if (extra <= 0 || !dice.length) return energySuccessRate(dice, cost)
  const faces = dice.map(dieFaces)
  // 要多擲的骰子組合：不超過手上的顆數時每顆最多選一次
  const combos = []
  const build = (start, picked) => {
    if (picked.length === Math.min(extra, dice.length)) return combos.push(picked)
    for (let i = start; i < dice.length; i++) build(i + 1, [...picked, i])
  }
  build(0, [])
  if (extra > dice.length || 6 ** dice.length * combos.length * 6 ** extra > 400000) {
    const wanted = new Set(cost.filter((c) => c !== 'normal'))
    const score = (die) => dieFaces(die).reduce((s, f) => s + f.filter((e) => wanted.has(e)).length * 10 + f.length, 0)
    const ranked = [...dice].sort((a, b) => score(b) - score(a))
    return energySuccessRate([...dice, ...Array.from({ length: extra }, (_, k) => ranked[k % ranked.length])], cost)
  }
  /** 已經有 energies 時，再擲 picked 這幾顆的成功率 */
  const after = (energies, picked) => {
    let success = 0
    let total = 0
    const walk = (k, all) => {
      if (k === picked.length) {
        total++
        if (checkCost(cost, all)) success++
        return
      }
      for (const face of faces[picked[k]]) walk(k + 1, all.concat(face))
    }
    walk(0, energies)
    return success / total
  }
  let sum = 0
  let count = 0
  const first = (i, energies) => {
    if (i === faces.length) {
      count++
      // 已經成功就不用再算；否則挑最好的那一組
      sum += checkCost(cost, energies) ? 1 : Math.max(...combos.map((c) => after(energies, c)))
      return
    }
    for (const face of faces[i]) first(i + 1, energies.concat(face))
  }
  first(0, [])
  return sum / count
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
