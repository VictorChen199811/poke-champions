import { STAT_KEYS, MAX_PER, TOTAL_EV } from '../composables/useTeamStore'
import { calcSpreadSpeed } from './speedTiersCalc'
import { battleSpeed } from './goalChecks'
import { buildMyFighter, duelField, estimateOpponentSpread, intimidateRanks, slugOf } from './battleMatchup'
import { isMegaPokemon, resolveTypesFromPayload } from './battleRules'
import { quickProfile, readSpread } from './quickDamage'
import { makeDamageScenario, withPercent } from './damageInputs'
import { calcScenario } from './damageScenario'
import { effectiveDefAbility, koChance, ATK_ITEMS, DEF_ITEMS, OTHER_ITEM } from './damageCalc'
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

// Keep the real item slug for both directions. A defender's scarf still affects Electro Ball.
export function battleProfile(member, moves) {
  const pokemon = member.display || member.pokemon
  if (!pokemon || !STAT_KEYS.every(k => Number(pokemon[k]) > 0 && Number(pokemon[k]) <= 255)) return null
  const types = resolveTypesFromPayload(member.types?.length ? member.types : pokemon)
  if (!types.length) return null
  const enriched = (member.moves || []).filter(Boolean).map(m => {
    const known = lookup(moves, slugOf(m))
    if (known) return m.suggested ? { ...known,suggested:true } : known
    return m.typeName && !m.type ? { ...m, type:m.typeName } : m
  })
  const data = { ...member, pokemon, types, moves:enriched }
  const fighter = buildMyFighter(data)
  const { box, nature } = quickProfile({ team:data, pokemon, side:'attacker', megaAbility:data.ability })
  box.item = isMegaPokemon(pokemon) || ['none','no-item'].includes(fighter.item) ? null : fighter.item
  box.types = types
  if (!STAT_KEYS.every(k => Number.isInteger(box.statPoints[k]) && box.statPoints[k] >= 0 && box.statPoints[k] <= MAX_PER)) return null
  if (STAT_KEYS.reduce((sum,k) => sum + box.statPoints[k],0) > TOTAL_EV) return null
  return { member:data, fighter, box, nature, source:member.source || 'team' }
}

export function speedFor(profile, field, wind) {
  const ability = profile.box.ability
  const weather = { 'swift-swim':'rain', chlorophyll:'sun', 'sand-rush':'sand', 'slush-rush':'snow' }[ability]
  const boost = (weather && field.weather === weather) ||
    (ability === 'surge-surfer' && field.terrain === 'electric')
  const raw = calcSpreadSpeed(profile.box.pokemon.speed, {
    sps:profile.box.statPoints.speed, nature:10 + profile.box.natureBoost.speed,
  })
  const multiplier = (profile.box.item === 'choice-scarf' ? 1.5 : 1) * (boost ? 2 : 1) * (wind ? 2 : 1)
  return battleSpeed(raw, 0, multiplier)
}

export function rollsFor(attacker, defender, move, field, atkSpeed, defSpeed, turn) {
  const ranks = turn ? turn.ranks : defender.box.ability === 'intimidate' ? intimidateRanks(attacker.fighter) : null
  const defensiveRanks = turn ? turn.defensiveRanks : attacker.box.ability === 'intimidate' ? intimidateRanks(defender.fighter) : null
  const physical = String(move.category || 'PHYSICAL').toUpperCase() === 'PHYSICAL'
  const a = { ...attacker.box, rank:ranks?.[physical ? 'physical' : 'special'] ?? 0 }
  const d = { ...defender.box, atkRank:defensiveRanks?.physical ?? 0 }
  const scenario = makeDamageScenario(a,d,field,move,{ atkSpeed,defSpeed,moveCondition:turn?.condition },
    { spreadHitsMultiple:turn?.multiple ?? true })
  if (!scenario) return null
  const result = withPercent(calcScenario(scenario,{ firstTurnOnly:true }))
  if (!result || result.immuneReason === 'fail') return null
  const endure = result.curHp === result.hp && result.nHits === 1 && result.max >= result.hp &&
    (d.item === 'focus-sash' || effectiveDefAbility(a.ability,d.ability) === 'sturdy' && a.ability !== 'mold-breaker')
  const ko = !endure && result.max >= result.curHp ? koChance(result.hitRolls,[],result.curHp,1) : null
  const chance = ko?.hits === 1 ? ko.chance || 0 : 0
  return { move, result, endure, chance, scenario, a, d }
}

// Compare a single hit window at full HP. No invented STAB, combo opener, or
// guaranteed survival when the opponent's attack set is unavailable.
function strongest(attacker, defender, field, atkSpeed, defSpeed) {
  return attacker.fighter.moves.map(move => rollsFor(attacker,defender,move,field,atkSpeed,defSpeed))
    .filter(Boolean).sort((a,b) => b.chance - a.chance || b.result.min - a.result.min ||
      b.result.max - a.result.max)[0] || null
}

export function checkDuel(own, foe, mode, rule = 'normal') {
  if (!own || !foe) return null
  const field = { ...duelField(own.fighter,foe.fighter),
    format:mode === 'single' ? 'singles' : 'doubles', sides:{ attacker:{},defender:{} } }
  const speed = speedFor(own,field,rule === 'wind')
  const rival = speedFor(foe,field,false)
  const order = Math.sign(rule === 'room' ? rival - speed : speed - rival)
  const attack = strongest(own,foe,field,speed,rival)
  const incoming = strongest(foe,own,field,rival,speed)
  const survives = incoming ? incoming.chance === 0 : null
  return { own, foe, speed, rival, order, attack, incoming, survives, field, rule }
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

// Attack availability can differ between sides. Exclude unknown matchups
// from each denominator, while still counting an immune hit as known.
export function tally(lineup) {
  const rows = lineup.filter(Boolean)
  const measure = (eligible, passes) => ({
    count:eligible.filter(passes).length, total:eligible.length,
  })
  return {
    faster:measure(rows, d => d.order > 0),
    ko:measure(rows.filter(d => d.attack), d => d.attack.chance === 1),
    tank:measure(rows.filter(d => d.incoming), d => d.survives),
  }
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
