import { MAX_PER, STAT_KEYS, TOTAL_EV } from '../composables/useTeamStore'
import { NATURE_DEFS } from '../constants/pokemonNatures'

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

// Showdown 的中性性格以 Hardy 等名稱出現，建構器只有一個無補正選項。
const neutral = new Set(['hardy', 'docile', 'bashful', 'quirky'])

export function commonNatures(data) {
  if (data?.message || !Array.isArray(data?.natures)) return []
  const rates = new Map()
  for (const row of data.natures) {
    const name = String(row?.name || '').trim().toLowerCase()
    const id = neutral.has(name) ? 'serious' : name
    if (!Object.hasOwn(NATURE_DEFS, id)) continue
    const rate = row.percent
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) continue
    rates.set(id, (rates.get(id) || 0) + rate)
  }
  return [...rates].map(([id, usage]) => ({ id, usage }))
    .sort((a, b) => b.usage - a.usage).slice(0, 3)
}
