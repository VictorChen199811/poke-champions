import { STAT_KEYS as stats, MAX_PER, TOTAL_EV } from './teamStats'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { calcSpreadSpeed } from './speedTiersCalc'
import { battleSpeed } from './goalChecks'
import { buildMyFighter, duelField, fieldSpeedMultiplier, intimidateRanks, slugOf } from './battleMatchup'
import { isMegaPokemon, resolveTypesFromPayload } from './battleRules'
import { makeDamageScenario, withPercent, normalizeTypesFromPokemon } from './damageInputs'
import { calcScenario } from './damageScenario'
import { effectiveDefAbility, koChance, SPECIAL_VS_DEFENSE_MOVES } from './damageCalc'

export function profileBox(pokemon, spread, ability, item, teamMoves) {
  const nature = Object.hasOwn(NATURE_DEFS, spread.nature) ? spread.nature : 'serious'
  const mult = NATURE_DEFS[nature].mult
  const statPoints = Object.fromEntries(stats.map(k => [k, Number(spread.statPoints?.[k] || 0)]))
  const natureBoost = Object.fromEntries(stats.slice(1).map(k => [k, Math.sign((mult[k] || 1) - 1)]))
  const box = {
    pokemon, statPoints, natureBoost, ability: slugOf(ability), item, types: normalizeTypesFromPokemon(pokemon),
    teamMoves, teamMovesFor: teamMoves.length ? pokemon.apiName : null,
    rank: 0, atkRank: 0, hpPct: 100, status: null, crit: false, abilityOn: false,
    alliesFainted: 0, boostCount: 0, metronomeUses: 1,
  }
  return { box, nature }
}

// Keep the real item slug for both directions. A defender's scarf still affects Electro Ball.
export function resolvedProfile(member) {
  const pokemon = member.display || member.pokemon
  if (!pokemon || !stats.every(k => Number(pokemon[k]) > 0 && Number(pokemon[k]) <= 255)) return null
  const types = resolveTypesFromPayload(member.types?.length ? member.types : pokemon)
  if (!types.length) return null
  const enriched = (member.moves || []).filter(Boolean).map(m => {
    return m.typeName && !m.type ? { ...m, type:m.typeName } : m
  })
  const data = { ...member, pokemon, types, moves:enriched }
  const fighter = buildMyFighter(data)
  const { box, nature } = profileBox(pokemon, data, data.ability, fighter.item, enriched.map(slugOf).filter(Boolean))
  box.item = isMegaPokemon(pokemon) || ['none','no-item'].includes(fighter.item) ? null : fighter.item
  box.types = types
  if (!stats.every(k => Number.isInteger(box.statPoints[k]) && box.statPoints[k] >= 0 && box.statPoints[k] <= MAX_PER)) return null
  if (stats.reduce((sum,k) => sum + box.statPoints[k],0) > TOTAL_EV) return null
  return { member:data, fighter, box, nature, source:member.source || 'team' }
}

export function speedFor(profile, field, wind, rank = 0) {
  const raw = calcSpreadSpeed(profile.box.pokemon.speed, {
    sps:profile.box.statPoints.speed, nature:10 + profile.box.natureBoost.speed,
  })
  const multiplier = (profile.box.item === 'choice-scarf' ? 1.5 : 1) * fieldSpeedMultiplier(profile.box.ability, field) * (wind ? 2 : 1)
  return battleSpeed(raw, rank, multiplier)
}

export function rollsFor(attacker, defender, move, field, atkSpeed, defSpeed, turn) {
  const ranks = turn ? turn.ranks : defender.box.ability === 'intimidate' ? intimidateRanks(attacker.fighter) : null
  const defensiveRanks = turn ? turn.defensiveRanks : attacker.box.ability === 'intimidate' ? intimidateRanks(defender.fighter) : null
  const physical = String(move.category || 'PHYSICAL').toUpperCase() === 'PHYSICAL'
  const a = { ...attacker.box, rank:ranks?.[physical ? 'physical' : 'special'] ?? 0 }
  const defense = physical || SPECIAL_VS_DEFENSE_MOVES.includes(slugOf(move)) ? 'defense' : 'specialDefense'
  const d = { ...defender.box, rank: defensiveRanks?.[defense] ?? defender.box.rank, atkRank:defensiveRanks?.physical ?? 0 }
  const attack = slugOf(move) === 'last-respects' && !Number(move.power) ? { ...move, power: 50 } : move
  const scenario = makeDamageScenario(a,d,field,attack,{ atkSpeed,defSpeed,moveCondition:turn?.condition },
    { spreadHitsMultiple:turn?.multiple ?? true, lastRespects:a.alliesFainted })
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
function strongest(attacker, defender, field, atkSpeed, defSpeed, usable) {
  const moves = usable ? attacker.fighter.moves.filter(move => usable(attacker, move, field, defender)) : attacker.fighter.moves
  return moves.map(move => rollsFor(attacker,defender,move,field,atkSpeed,defSpeed))
    .filter(Boolean).sort((a,b) => b.chance - a.chance || b.result.min - a.result.min ||
      b.result.max - a.result.max)[0] || null
}

export function checkDuel(own, foe, mode, rule = 'normal', usable) {
  if (!own || !foe) return null
  const field = { ...duelField(own.fighter,foe.fighter),
    format:mode === 'single' ? 'singles' : 'doubles', sides:{ attacker:{},defender:{} } }
  const speed = speedFor(own,field,rule === 'wind')
  const rival = speedFor(foe,field,false)
  const order = Math.sign(rule === 'room' ? rival - speed : speed - rival)
  const attack = strongest(own,foe,field,speed,rival,usable)
  const incoming = strongest(foe,own,field,rival,speed,usable)
  const survives = incoming ? incoming.chance === 0 : null
  return { own, foe, speed, rival, order, attack, incoming, survives, field, rule }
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
