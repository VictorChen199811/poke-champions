import { NATURE_DEFS } from '../../constants/pokemonNatures'
import { isMegaPokemon, parseMegaStoneInfo, resolveEffectivePokemon } from '../battleRules'
import { buildMyFighter, legalLineup } from '../battleMatchup'
import { speciesKey } from '../teamCheckup'
import { MAX_PER, STAT_KEYS, TOTAL_EV } from '../teamStats'
import { slotSnapshot } from './request'
import { assertCompatible, hasStats, knownTypes } from './snapshot'

export function effectiveForm(pokemon, heldItem, snapshot) {
  const info = parseMegaStoneInfo(heldItem)
  const stone = heldItem?.category ? heldItem.category === 'MEGA_STONE' : Boolean(info)
  if (!stone) return pokemon
  const form = resolveEffectivePokemon({ pokemon, heldItem }, snapshot.megaByDex)
  // The UI tolerates a missing X/Y variant. Generation requires an exact match.
  if (!isMegaPokemon(form) || !info) return null
  if (info.variant && !form.apiName.endsWith('-mega-' + info.variant)) return null
  return form
}

// Full rosters share legality checks with search, but do not have search
// constraints. Never synthesize an empty or six-core generation request.
function validate(snapshot, slots, request, final) {
  if (request) assertCompatible(request, snapshot)
  const errors = []
  const missing = []
  const members = []
  const seenSpecies = new Map()
  const seenItems = new Map()
  const megas = []
  let possibleMega = 0
  if (!Array.isArray(slots) || slots.length !== 6) throw new TypeError('invalidSlots')
  if (request && !request.slots.some(Boolean)) errors.push({ code: 'needsCore', field: 'slots' })
  if (request?.slots.every(Boolean)) errors.push({ code: 'fullTeam', field: 'slots' })
  const exclusions = new Set((request?.excluded ?? []).map(id => {
    const p = id.startsWith('api:') && snapshot.roster.get(id.slice(4))
    return p ? speciesKey(p) : id
  }))
  for (let slot = 0; slot < 6; slot++) {
    const core = request?.slots[slot]
    const locks = request?.locks[slot]
    const error = (code, field, detail = {}) => errors.push({ code, slot, field, ...detail })
    const member = slotSnapshot(slots[slot])
    if (core && member?.pokemon.apiName !== core.pokemon.apiName) error('coreChanged', 'pokemon')
    if (!member) {
      if (final) error('emptySlot', 'pokemon')
      possibleMega++
      continue
    }
    const pokemon = snapshot.roster.get(member.pokemon.apiName)
    if (!pokemon || isMegaPokemon(pokemon)) {
      error(pokemon ? 'useBaseForm' : 'unknownSpecies', 'pokemon')
      continue
    }
    const key = speciesKey(pokemon)
    if (exclusions.has(key)) error('excludedSpecies', 'pokemon')
    if (seenSpecies.has(key)) error('duplicateSpecies', 'pokemon', { otherSlot: seenSpecies.get(key) })
    seenSpecies.set(key, slot)

    // Preflight checks only immutable values. Final validation checks every
    // field, including unlocked fields supplied by the candidate generator.
    function fieldValue(field, value, original, locked) {
      if (final && locked && value !== original) error('lockChanged', field)
      return final || locked ? value : null
    }
    const selected = field => fieldValue(field, member[field]?.name ?? null,
      core?.[field]?.name ?? null, locks?.[field])
    const itemName = selected('heldItem')
    const heldItem = snapshot.items.get(itemName)
    if (itemName != null) {
      if (!heldItem) error('unknownItem', 'heldItem')
      if (seenItems.has(itemName)) error('duplicateItem', 'heldItem', { otherSlot: seenItems.get(itemName) })
      seenItems.set(itemName, slot)
    } else if (final) missing.push({ slot, field: 'heldItem', intentional: !!locks?.heldItem })
    const display = effectiveForm(pokemon, heldItem, snapshot)
    if (!display) {
      error('invalidStone', 'heldItem')
      continue
    }
    if (isMegaPokemon(display)) megas.push(slot)
    else if (!final && !locks?.heldItem && snapshot.megaByDex.has(Number(pokemon.nationalDexNumber))) possibleMega++
    const types = knownTypes(display)
    if (final && (!types.length || !hasStats(display))) error('missingSpeciesData', 'pokemon')

    function lookup(list, name, field, code) {
      if (name == null) {
        if (final) missing.push({ slot, field })
        return null
      }
      const record = list?.find(row => row.name === name)
      if (!record) error(list?.length ? code : 'missingCatalog', field)
      return record
    }
    // An unlocked stone may change the active ability pool. Defer that one
    // check until a form has been chosen, while still checking the base ability.
    const formPending = !final && !locks?.heldItem && snapshot.megaByDex.has(Number(pokemon.nationalDexNumber))
    const ability = formPending ? null : lookup(snapshot.abilities?.[display.apiName], selected('ability'), 'ability', 'invalidAbility')
    const base = selected('baseAbility')
    const baseAbility = isMegaPokemon(display) || base != null
      ? lookup(snapshot.abilities?.[pokemon.apiName], base, 'baseAbility', 'invalidAbility') : null
    const nature = fieldValue('nature', member.nature, core?.nature, locks?.nature)
    if (nature != null && !Object.hasOwn(NATURE_DEFS, nature)) error('invalidNature', 'nature')
    if (final && !nature) missing.push({ slot, field: 'nature' })

    const used = new Map()
    if (slots[slot].moves?.length > 4) error('tooManyMoves', 'moves')
    const moves = member.moves.map((move, i) => {
      const field = 'moves.' + i
      const name = fieldValue(field, move?.name, core?.moves[i]?.name, locks?.moves[i])
      if (name && used.has(name)) error('duplicateMove', field, { otherField: 'moves.' + used.get(name) })
      used.set(name, i)
      return lookup(snapshot.moves?.[pokemon.apiName], name, field, 'invalidMove')
    })
    let points = 0
    for (const k of STAT_KEYS) {
      const field = 'statPoints.' + k
      const n = fieldValue(field, member.statPoints[k], core?.statPoints[k], locks?.statPoints[k])
      if (n == null) continue
      if (!Number.isInteger(n) || n < 0 || n > MAX_PER) error('invalidPoints', field)
      else points += n
    }
    if (points > TOTAL_EV) error('pointLimit', 'statPoints', { points })
    if (final && points < TOTAL_EV) missing.push({
      slot, field: 'statPoints', remaining: TOTAL_EV - points,
      intentional: STAT_KEYS.every(k => locks?.statPoints[k] || member.statPoints[k] === MAX_PER),
    })
    members.push({ slotIdx: slot, pokemon, display, types, ability, baseAbility, heldItem, moves, nature,
      statPoints: member.statPoints })
  }
  const limit = request?.megaSlots ?? 2
  if (megas.length > limit || (request?.megaSlots != null && megas.length + possibleMega < limit)) {
    errors.push({ code: 'megaQuota', field: 'megaSlots', slots: megas, limit })
  }
  const legal = !errors.length
  const complete = final && legal && !missing.length
  return { errors, missing, legal, complete, members, megaSlots: megas,
    ready: legal && !request?.confirmations.length && (!final || complete) }
}

export function validateRequest(request, snapshot) {
  return validate(snapshot, request.slots, request, false)
}

export function validateTeam(request, snapshot, slots) {
  return validate(snapshot, slots, request, true)
}

export function validateCompleteTeam(snapshot, slots) {
  return validate(snapshot, slots, null, true)
}

export function asFighter(member) {
  return buildMyFighter({ ...member, pokemon: member.display ?? member.pokemon })
}

// Selection locks are intentionally independent of the builder's core slots.
export function validSelection(format, members, indices) {
  const count = format === 'singles' ? 3 : 4
  if (!['singles', 'doubles'].includes(format) || indices.length !== count ||
    new Set(indices).size !== count) return false
  const chosen = indices.map(i => members.find(m => m.slotIdx === i))
  return chosen.every(Boolean) && legalLineup(chosen.map(asFighter))
}
