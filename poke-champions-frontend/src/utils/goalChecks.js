import { applySpeedBoost } from './speedTiersCalc'
import { calcScenario } from './damageScenario'
import { withPercent } from './damageInputs'

export function battleSpeed(speed, rank, multiplier) {
  return Math.floor(applySpeedBoost(speed, rank) * multiplier)
}

export function movesFirst(speed, foe, reverse) {
  return reverse ? speed < foe : speed > foe
}

// Shared by the live goal list, the optimizer and the final pre-apply check.
export function damageCheck(kind, scenario, missing = false) {
  const r = withPercent(calcScenario(scenario, { firstTurnOnly: true }))
  if (!r) return null
  const hp = r.curHp - (r.srDmg || 0)
  const pass = !missing && hp > 0 && (kind === 'ko' ? !r.immune && r.min >= hp : r.max < hp)
  return { pass, missing, range: r.pctMin + '–' + r.pctMax + '%' }
}
