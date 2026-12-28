import { MAX_PER, STAT_KEYS, TOTAL_EV } from '../composables/useTeamStore'

const shortKeys = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']

// MetaRoll counts natures and point spreads separately. A spread can stand alone.
export function readStatPoints(raw) {
  if (!raw) return null
  const values = shortKeys.map(key => Number(raw[key] ?? 0))
  if (values.some(n => !Number.isInteger(n) || n < 0 || n > MAX_PER)) return null
  const sum = values.reduce((a, b) => a + b, 0)
  if (!sum || sum > TOTAL_EV) return null
  return Object.fromEntries(STAT_KEYS.map((k, i) => [k, values[i]]))
}

export function commonSpreads(data) {
  if (data?.message || !Array.isArray(data?.spreads)) return []
  return data.spreads.flatMap(row => {
    const statPoints = readStatPoints(row?.statPoints)
    if (!statPoints) return []
    const percent = row.percent
    const usage = Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent : null
    return [{ statPoints, usage }]
  }).sort((a, b) => (b.usage ?? -1) - (a.usage ?? -1)).slice(0, 3)
}
