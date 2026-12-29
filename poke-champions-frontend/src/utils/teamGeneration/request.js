import { MAX_PER, STAT_KEYS, TOTAL_EV } from '../teamStats'
import { speciesKey } from '../teamCheckup'

export const SCORE_VERSION = 'v2'
export const TACTICS = ['auto', 'tailwind', 'trick-room', 'sun', 'rain', 'sand', 'snow']
const MODES = { singles: 'single', doubles: 'double' }
const FIELDS = ['ability', 'baseAbility', 'heldItem', 'nature']
const MOVES = [0, 1, 2, 3]
const named = value => value == null ? null : { name: value.name ?? value }

// Only copy public game identifiers. A builder slot can contain Vue proxies,
// private notes, or stale catalogs. Hydrate the IDs from the current roster later.
export function slotSnapshot(member) {
  if (!member?.pokemon) return null
  return {
    pokemon: { apiName: member.pokemon.apiName },
    ability: named(member.ability),
    baseAbility: named(member.baseAbility),
    heldItem: named(member.heldItem),
    nature: member.nature ?? null,
    moves: MOVES.map(i => named(member.moves?.[i])),
    statPoints: Object.fromEntries(STAT_KEYS.map(k => [k, member.statPoints?.[k] ?? 0])),
  }
}

export function draftKey(format, members) {
  return JSON.stringify([format, members.map(slotSnapshot)])
}

function locksFor(member, override = {}) {
  if (!member) return null
  const locks = {}
  for (const field of FIELDS) locks[field] = override[field] ?? (member[field] != null)
  locks.moves = MOVES.map(i => override.moves?.[i] ?? Boolean(member.moves[i]))
  locks.statPoints = Object.fromEntries(STAT_KEYS.map(key =>
    [key, override.statPoints?.[key] ?? (member.statPoints[key] !== 0)]))
  if (![...FIELDS.map(k => locks[k]), ...locks.moves, ...Object.values(locks.statPoints)]
    .every(value => typeof value === 'boolean')) throw new TypeError('invalidLocks')
  return locks
}

/**
 * slots: six builder members or nulls. locks[slot] mirrors the member shape
 * with booleans (true = preserve even an empty field, false = release).
 * Exclusions are base/form roster records or canonical speciesKey strings.
 * megaSlots: null = automatic, 0/1/2 = exact count on the six-member roster.
 */
export function createRequest({ format, rulesVersion, dataVersion, slots, locks = [],
  excluded = [], tactic = 'auto', megaSlots = null }) {
  if (!Object.hasOwn(MODES, format)) throw new TypeError('invalidFormat')
  if (![rulesVersion, dataVersion].every(v => typeof v === 'string' && v.trim())) throw new TypeError('missingVersion')
  if (!Array.isArray(slots) || slots.length !== 6 || slots.some(m => m?.moves?.length > 4)) throw new TypeError('invalidSlots')
  if (![null, 0, 1, 2].includes(megaSlots) || !TACTICS.includes(tactic)) throw new TypeError('invalidConstraints')
  const original = Array.from(slots, slotSnapshot)
  const fields = original.map((m, i) => locksFor(m, locks[i]))
  // The store cannot distinguish a default value from a deliberate choice.
  // Surface these once, before starting a search, instead of guessing intent.
  const confirmations = []
  original.forEach((member, slot) => {
    if (!member) return
    const ask = field => confirmations.push({ slot, field })
    if (member.nature === 'serious' && locks[slot]?.nature == null) ask('nature')
    if (!member.heldItem && locks[slot]?.heldItem == null) ask('heldItem')
    if (STAT_KEYS.every(k => member.statPoints[k] === 0) &&
      STAT_KEYS.some(k => locks[slot]?.statPoints?.[k] == null)) ask('statPoints')
  })
  const keys = excluded.map(x => typeof x === 'string' ? x : speciesKey(x))
  if (!keys.every(key => /^(dex:[1-9]\d*|api:[a-z0-9_-]+)$/.test(key))) throw new TypeError('invalidExclusion')
  return {
    format, battleMode: MODES[format], rulesVersion, dataVersion, scoreVersion: SCORE_VERSION,
    slots: original, locks: fields, excluded: [...new Set(keys)].sort(), tactic, megaSlots, confirmations,
  }
}

// Keep locked move positions. Fill holes in candidate order without duplicating
// a locked move. A short candidate remains incomplete for the validator.
export function mergeCore(request, slot, candidate) {
  const original = request.slots[slot]
  const result = slotSnapshot(candidate)
  if (!original) return result
  if (result?.pokemon.apiName !== original.pokemon.apiName) throw new TypeError('coreChanged')
  const locks = request.locks[slot]
  for (const key of FIELDS) if (locks[key]) result[key] = original[key]
  const used = new Set(original.moves.filter((m, i) => m && locks.moves[i]).map(m => m.name))
  const pool = result.moves.filter(m => m && !used.has(m.name))
  result.moves = MOVES.map(i => locks.moves[i] ? original.moves[i] : pool.shift() ?? null)

  let remaining = TOTAL_EV
  for (const key of STAT_KEYS) {
    if (!locks.statPoints[key]) continue
    result.statPoints[key] = original.statPoints[key]
    remaining -= original.statPoints[key]
  }
  const free = STAT_KEYS.filter(k => !locks.statPoints[k])
    .sort((a, b) => result.statPoints[b] - result.statPoints[a])
  // First respect the proposed spread, then put spare points on its priorities.
  for (const k of free) {
    result.statPoints[k] = Math.min(Math.max(0, remaining), MAX_PER, result.statPoints[k])
    remaining -= result.statPoints[k]
  }
  for (const k of free) {
    const extra = Math.min(Math.max(0, remaining), MAX_PER - result.statPoints[k])
    result.statPoints[k] += extra
    remaining -= extra
  }
  return structuredClone(result)
}
