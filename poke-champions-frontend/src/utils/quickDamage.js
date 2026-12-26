import { TOTAL_EV, MAX_PER, STAT_KEYS as stats } from '../composables/useTeamStore'
import { NATURE_DEFS } from '../constants/pokemonNatures'
import { estimateOpponentSpread, slugOf } from './battleMatchup'
import { ATK_ITEMS, DEF_ITEMS, OTHER_ITEM } from './damageCalc'
import { calcScenario } from './damageScenario'
import { FIXED_POWERLESS } from './moveTraits'
import { buildMoveLookupMap, metaStringLookupKeys } from './moveCatalog'
import { itemFromMetaLabel } from './itemCatalog'
import { isMega, makeDamageScenario, moveSlug, moveTypeName, normalizeTypesFromPokemon, withPercent } from './damageInputs'

const short = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']

function lookup(map, name) {
  for (const key of metaStringLookupKeys(name)) {
    if (map?.has(key)) return map.get(key)
  }
  return null
}

// MetaRoll 的性格和配點是分開統計的分布，只有雙打可用。
export function readSpread(data) {
  const raw = data?.spreads?.[0]?.statPoints
  const nature = String(data?.natures?.[0]?.name || '').toLowerCase()
  if (!raw || !Object.hasOwn(NATURE_DEFS, nature)) return null
  const values = short.map(key => Number(raw[key] ?? 0))
  if (values.some(n => !Number.isInteger(n) || n < 0 || n > MAX_PER)) return null
  const sum = values.reduce((a, b) => a + b, 0)
  if (!sum || sum > TOTAL_EV) return null
  return { nature, statPoints: Object.fromEntries(stats.map((k, i) => [k, values[i]])) }
}

export function attackChoices(learnset, popular = []) {
  const valid = learnset.filter(m => moveTypeName(m) && m.name &&
    String(m.category).toUpperCase() !== 'STATUS' && (Number(m.power) > 0 || FIXED_POWERLESS.includes(moveSlug(m))))
  const map = buildMoveLookupMap(valid)
  const ordered = new Map()
  for (const name of popular) {
    const move = lookup(map, name)
    if (move) ordered.set(moveSlug(move), move)
  }
  const count = ordered.size
  for (const move of valid.slice().sort((a, b) => Number(b.power || 0) - Number(a.power || 0))) {
    if (!ordered.has(moveSlug(move))) ordered.set(moveSlug(move), move)
  }
  return { choices: [...ordered.values()], count }
}

export function quickProfile({ pokemon, team, row, roll, side, moveMap, itemMap, abilityMap, megaAbility }) {
  if (team?.custom) {
    return {
      box: team.custom.box, nature: team.nature,
      held: itemFromMetaLabel(team.heldItem, itemMap) || team.heldItem,
      ability: lookup(abilityMap, team.ability) || team.ability,
      source: 'advanced', popular: [team.custom.move], custom: team.custom,
    }
  }
  const metaMoves = (row?.moves || []).map(r => {
    const m = lookup(moveMap, r.moveName)
    return m && { ...m, rate: r.rate ?? r.presenceRate }
  }).filter(Boolean)
  const observed = readSpread(roll)
  const spread = team || observed || estimateOpponentSpread(pokemon, metaMoves)
  const nature = Object.hasOwn(NATURE_DEFS, spread.nature) ? spread.nature : 'serious'
  const mult = NATURE_DEFS[nature].mult
  const statPoints = Object.fromEntries(stats.map(k => [k, Number(spread.statPoints?.[k] || 0)]))
  const natureBoost = Object.fromEntries(stats.slice(1).map(k => [k, Math.sign((mult[k] || 1) - 1)]))
  const label = row?.items?.[0]?.itemLabel
  const held = team ? team.heldItem || team.item : itemFromMetaLabel(label, itemMap) || label
  const rawItem = slugOf(held)
  const itemSlug = isMega(pokemon) || ['none', 'no-item'].includes(rawItem) ? null : rawItem
  const supported = side === 'attacker' ? ATK_ITEMS : DEF_ITEMS
  const item = itemSlug ? supported.find(i => i.id === itemSlug)?.id || OTHER_ITEM : null
  const top = row?.abilities?.[0]?.abilityName
  const ab = team ? team.ability : top
  const ability = isMega(pokemon) ? megaAbility : lookup(abilityMap, slugOf(ab)) || ab
  const teamMoves = (team?.moves || []).map(slugOf).filter(Boolean)
  const box = {
    pokemon, statPoints, natureBoost, ability: slugOf(ability), item, types: normalizeTypesFromPokemon(pokemon),
    teamMoves, teamMovesFor: teamMoves.length ? pokemon.apiName : null,
    rank: 0, atkRank: 0, hpPct: 100, status: null, crit: false, abilityOn: false,
    alliesFainted: 0, boostCount: 0, metronomeUses: 1,
  }
  return {
    box, nature, held: itemSlug ? held : null, ability,
    source: team ? 'team' : observed ? 'observed' : 'estimate',
    popular: team ? teamMoves : (row?.moves || []).map(m => m.moveName),
  }
}

export function fillOpponents(slots, ranked) {
  const taken = new Set(slots.filter(Boolean).map(p => p.apiName))
  return slots.map(p => {
    if (p) return p
    const next = ranked.find(x => x && !taken.has(x.apiName))
    if (next) taken.add(next.apiName)
    return next || null
  })
}

export function calculateMatchup(attacker, defender, move, field, custom) {
  if (!attacker?.types?.length || !defender?.types?.length || !move) return null
  const sc = makeDamageScenario(attacker, defender, field, move,
    custom?.options || { hits: null, moveCondition: false, rageFistHits: 0 },
    {
      spreadHitsMultiple: field.spreadHitsMultiple, lastRespects: custom?.lastRespects,
      abilityCondition: custom?.box.abilityCondition,
    })
  return sc ? withPercent(calcScenario(sc)) : null
}
