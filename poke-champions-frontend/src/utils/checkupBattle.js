import { estimateOpponentSpread, slugOf } from './battleMatchup'
import { resolvedProfile } from './duelAnalysis'
import { readSpread } from './quickDamage'
import { ATK_ITEMS, DEF_ITEMS, OTHER_ITEM } from './damageCalc'
export { speedFor, rollsFor, checkDuel, tally } from './duelAnalysis'
import { encodeSide, toBase64Url } from './damageShare'
import { metaStringLookupKeys } from './moveCatalog'
import { itemFromMetaLabel } from './itemCatalog'

function lookup(map, raw) {
  for (const key of metaStringLookupKeys(raw)) {
    if (map?.has(key)) return map.get(key)
  }
}

export function usageMember(pokemon, row, catalogs, roll) {
  const moves = []
  for (const entry of row?.moves || []) {
    const move = lookup(catalogs.moves, entry.moveName)
    if (move && !moves.some(m => m.name === move.name)) moves.push(move)
    if (moves.length === 4) break
  }
  const abilityName = row?.abilities?.[0]?.abilityName
  const itemLabel = row?.items?.[0]?.itemLabel
  const ability = lookup(catalogs.abilities, abilityName) ||
    (abilityName ? { name:slugOf(abilityName), displayName:abilityName } : null)
  const heldItem = itemFromMetaLabel(itemLabel, catalogs.items) ||
    (itemLabel ? { name:slugOf(itemLabel), displayName:itemLabel } : null)
  const observed = readSpread(roll)
  const { nature, statPoints } = observed || estimateOpponentSpread(pokemon, moves)
  return { pokemon, moves, ability, heldItem, nature, statPoints, source:observed ? 'observed' : 'estimate' }
}

export function battleProfile(member, moves) {
  if (!moves) return resolvedProfile(member)
  const enriched = (member.moves || []).filter(Boolean).map(m => {
    const known = lookup(moves, slugOf(m))
    if (known) return m.suggested ? { ...known,suggested:true } : known
    return m.typeName && !m.type ? { ...m, type:m.typeName } : m
  })
  return resolvedProfile({ ...member, moves: enriched })
}

// The defensive score remains the baseline. Add up to 4 points for offense,
// 3 for taking a hit, and 2 for moving first. No free win for unknown moves.
export function matchupBonus(duel) {
  if (!duel) return 0
  const { attack, incoming, order } = duel
  const offense = attack ? 2 * Math.min(1,attack.result.min / attack.result.hp) + 2 * attack.chance : 0
  const defense = incoming ? 2 * (1 - incoming.chance) + Math.max(0,1 - incoming.result.max / incoming.result.hp) : 0
  return offense + defense + (attack && attack.result.max > 0 ? order + 1 : 0)
}

export function damageQuery(hit) {
  if (!hit) return null
  const { a,d,scenario:sc } = hit
  const side = (box, items, keys) => {
    const data = encodeSide(box,keys)
    if (data.it && !items.some(i => i.id === data.it)) data.it = OTHER_ITEM
    return data
  }
  const state = {
    v:1, a:side(a,ATK_ITEMS,[]), d:side(d,DEF_ITEMS,['atkRank']),
    f:{ fm:sc.doubles ? 'doubles' : 'singles', w:sc.field.weather, t:sc.field.terrain,
      s:{ attacker:{ helpingHand:sc.field.helpingHand },defender:{ screen:sc.field.screen,friendGuard:sc.field.friendGuard } } },
    m:{ s:sc.move.slug, o:{ atkSpeed:sc.options.atkSpeed, defSpeed:sc.options.defSpeed, moveCondition:sc.options.moveCondition },
      sp:sc.options.spreadHitsMultiple },
  }
  return { calc:toBase64Url(JSON.stringify(state)) }
}
