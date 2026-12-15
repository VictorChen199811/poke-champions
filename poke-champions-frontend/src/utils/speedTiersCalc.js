/**
 * 與速度線速查頁相同假設：無努力 +20、滿速 +52、急速 floor(滿速×1.1)。
 */

export function calcSpeeds(baseSpd) {
  const b = Number(baseSpd) || 0
  const noEv = b + 20
  const maxSpd = b + 52
  const extreme = Math.floor(maxSpd * 1.1)
  return { base: b, noEv, maxSpd, extreme }
}

export function calcDoubled(baseSpd) {
  const { maxSpd, extreme } = calcSpeeds(baseSpd)
  // 性格修正在算能力值時就已無條件捨去；天候／特性 ×2 是戰鬥中對已捨去的能力值再乘 2
  return {
    maxDoubled: maxSpd * 2,
    extremeDoubled: extreme * 2,
  }
}

/**
 * 分組依「種族速度」區間（非計算後急速）。
 */
export function tierIndexByBase(baseSpd) {
  const b = Number(baseSpd) || 0
  if (b >= 120) return 0
  if (b >= 110) return 1
  if (b >= 100) return 2
  if (b >= 90) return 3
  if (b >= 80) return 4
  if (b >= 70) return 5
  if (b >= 60) return 6
  if (b >= 42) return 7
  return 8
}

/** 「實際速度排序」檢視的配點，由快到慢。sps＝速度能力點數，nature＝性格修正（以十分之幾表示，避免浮點誤差）。 */
export const SPEED_SPREADS = [
  { key: 'extreme', sps: 32, nature: 11 },
  { key: 'max', sps: 32, nature: 10 },
  { key: 'noEv', sps: 0, nature: 10 },
  { key: 'min', sps: 0, nature: 9 },
]

/** 速度能力階級，由高到低 */
export const SPEED_BOOSTS = [6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6]

export function calcSpreadSpeed(baseSpd, { sps, nature }) {
  const b = Number(baseSpd) || 0
  return Math.floor(((b + 20 + sps) * nature) / 10)
}

/** 能力階級修正套用在已捨去的能力值上，再捨去一次 */
export function applySpeedBoost(speed, boost) {
  return Math.floor((speed * (2 + Math.max(boost, 0))) / (2 - Math.min(boost, 0)))
}

/**
 * 把名冊展開成「實際速度」清單：同速合併成一組，組內每行是一種（種族速度 × 配點 × 階級）組合。
 * @returns {{ speed: number, lines: { key: string, base: number, spread: string, boost: number, pokemon: object[] }[] }[]}
 */
export function buildActualSpeedGroups(pokemonList, spreadKeys, boosts) {
  const byBase = new Map()
  for (const p of pokemonList) {
    if (!byBase.has(p.speed)) byBase.set(p.speed, [])
    byBase.get(p.speed).push(p)
  }
  const spreads = SPEED_SPREADS.filter((s) => spreadKeys.includes(s.key))

  const bySpeed = new Map()
  for (const [base, pokemon] of byBase) {
    for (const spread of spreads) {
      const unboosted = calcSpreadSpeed(base, spread)
      for (const boost of boosts) {
        const speed = applySpeedBoost(unboosted, boost)
        if (!bySpeed.has(speed)) bySpeed.set(speed, [])
        bySpeed.get(speed).push({ key: `${base}-${spread.key}-${boost}`, base, spread: spread.key, boost, pokemon })
      }
    }
  }
  return [...bySpeed]
    .map(([speed, lines]) => ({
      speed,
      lines: lines.sort((a, b) => a.boost - b.boost || b.base - a.base),
    }))
    .sort((a, b) => b.speed - a.speed)
}
