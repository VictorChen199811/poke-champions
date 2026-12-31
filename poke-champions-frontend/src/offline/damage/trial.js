import { hasMoveFlags } from '../../data/moveFlags.js'
import { ATK_ITEMS, DEF_ITEMS, TYPES } from '../../utils/damageCalc.js'
import { makeDamageScenario, withPercent } from '../../utils/damageInputs.js'
import { calcScenario } from '../../utils/damageScenario.js'

// Fixed builds only. No saved teams, shared URLs or arbitrary moves enter the trial.
const garchomp = { pokemon: 'garchomp', ability: 'rough-skin', item: 'soft-sand' }
export const trials = [
  {
    attacker: garchomp, move: 'earthquake',
    defender: { pokemon: 'metagross', ability: 'clear-body', item: 'shuca-berry' },
  },
  {
    attacker: { pokemon: 'milotic', ability: 'competitive', item: 'choice-specs' }, move: 'ice-beam',
    defender: { pokemon: 'garchomp', ability: 'rough-skin', item: 'yache-berry' },
  },
  {
    attacker: { pokemon: 'sylveon', ability: 'pixilate', item: 'life-orb' }, move: 'hyper-voice',
    defender: { pokemon: 'dragonite', ability: 'multiscale', item: 'assault-vest' },
  },
  {
    attacker: garchomp, move: 'earthquake',
    defender: { pokemon: 'rotom-wash', ability: 'levitate', item: 'assault-vest' },
  },
]

export const stats = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
const named = row => ['displayName', 'chineseName', 'japaneseName'].every(key => typeof row?.[key] === 'string' && row[key].trim())
const positive = n => Number.isInteger(n) && n > 0

// The online calculator tolerates manual input and defaults. Never infer missing
// fields in a fixed example (in particular a missing type, ability or item).
function validate(data, trial) {
  if (!trial) return 'roster'
  for (const side of [trial.attacker, trial.defender]) {
    const pokemon = data?.pokemon?.[side.pokemon]
    if (!named(pokemon) || pokemon.apiName !== side.pokemon || !stats.every(k => positive(pokemon[k]))) return 'roster'
    const types = pokemon.types
    if (!Array.isArray(types) || ![1, 2].includes(types.length) || types.length !== pokemon.typeCount ||
        new Set(types).size !== types.length || !types.every(t => TYPES.includes(t))) return 'types'
    if (!named(data.abilities?.[side.ability]) || pokemon.ability !== side.ability) return 'ability'
    const items = side === trial.attacker ? ATK_ITEMS : DEF_ITEMS
    if (!named(data.items?.[side.item]) || !items.some(it => it.id === side.item)) return 'item'
  }
  const move = data.moves?.[trial.move]
  if (!named(move) || move.name !== trial.move || !hasMoveFlags(move.name) ||
      !['SPECIAL', 'PHYSICAL'].includes(move.category) || !positive(move.power) ||
      data.pokemon[trial.attacker.pokemon].move !== trial.move) return 'move'
  if (!TYPES.includes(move.type)) return 'types'
}

export function calculateTrial(data, index, { doubles = true, critical = false, items = true } = {}) {
  const trial = trials[index]
  const error = validate(data, trial)
  if (error) return { error }
  const move = data.moves[trial.move]
  const attackStat = move.category === 'PHYSICAL' ? 'attack' : 'specialAttack'
  function box(side, stat) {
    const pokemon = data.pokemon[side.pokemon]
    return {
      pokemon, types: pokemon.types, statPoints: { [stat]: 32 }, natureBoost: {}, hpPct: 100,
      ability: side.ability, item: items ? side.item : null, rank: 0,
    }
  }
  const attacker = box(trial.attacker, attackStat)
  attacker.crit = critical
  const defender = box(trial.defender, 'hp')
  const field = { format: doubles ? 'doubles' : 'singles', sides: { attacker: {}, defender: {} } }
  const scenario = makeDamageScenario(attacker, defender, field, move)
  const result = scenario && withPercent(calcScenario(scenario))
  if (result?.rolls?.length !== 16 || !result.rolls.every(n => Number.isInteger(n) && n >= 0)) return { error: 'move' }
  return { attacker, defender, move, result }
}
