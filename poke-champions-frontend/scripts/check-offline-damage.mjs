// Run manually with the same public roster settings as the production build.
// --write regenerates only the validated fixed-matchup subset. Never cache API responses.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { loadEnv } from 'vite'
import { applyPokemonListOverrides } from '../src/data/pokemonRosterOverrides.js'
import { applyItemNameOverrides } from '../src/data/itemNameOverrides.js'
import { calculateTrial, stats, trials } from '../src/offline/damage/trial.js'
import { TYPES } from '../src/utils/damageCalc.js'
import { makeDamageScenario } from '../src/utils/damageInputs.js'
import { calcScenario } from '../src/utils/damageScenario.js'

const env = loadEnv('production', process.cwd(), 'VITE_')
const root = env.VITE_API_BASE_URL.replace(/\/$/, '') + '/api/roster'
const file = new URL('../src/offline/damage/sample.json', import.meta.url)
const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 16)
const pick = (row, keys = []) => Object.fromEntries(
  ['displayName', 'chineseName', 'japaneseName', ...keys].map(key => [key, row[key]]),
)
function measure(label, value) {
  const text = JSON.stringify(value)
  const times = []
  for (let i = 0; i < 31; i++) {
    const start = performance.now()
    JSON.parse(text)
    times.push(performance.now() - start)
  }
  const median = times.sort((a, b) => a - b)[15]
  console.log(label, Buffer.byteLength(text), 'bytes, gzip', gzipSync(text).length, 'bytes, median parse', median.toFixed(3), 'ms')
  return hash(text)
}

async function get(path) {
  const res = await fetch(root + path, {
    headers: env.VITE_API_KEY ? { 'X-Api-Key': env.VITE_API_KEY } : {},
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) throw new Error(path + ' HTTP ' + res.status)
  return res.json()
}

const start = performance.now()
const [roster, details, catalog, types] = await Promise.all(['/pokemon', '/pokemon/details', '/items', '/types'].map(get))
console.log('Fetch + decode, four parallel requests:', Math.round(performance.now() - start), 'ms')
measure('Public responses', [roster, details, catalog, types])
assert.deepEqual(types.map(t => t.name).sort(), [...TYPES].sort())

const pokemon = Object.fromEntries(applyPokemonListOverrides(roster).map(p => [p.apiName, p]))
const items = Object.fromEntries(applyItemNameOverrides(catalog).map(it => [it.name, it]))
const { moves, abilities } = details
const compact = (dict, fields) => Object.fromEntries(Object.keys(dict).sort().map(key => [key, pick(dict[key], fields)]))
const moveKeys = ['name', 'type', 'power', 'category']
const speciesKeys = ['apiName', 'types', ...stats]
const full = {
  pokemon: compact(pokemon, [...speciesKeys, 'mega']),
  moves: compact(moves, moveKeys), abilities: compact(abilities), items: compact(items),
}
for (const [id, p] of Object.entries(full.pokemon)) {
  const entry = details.pokemon[id]
  if (!entry) {
    // Local form fallbacks can have stats but no public learnset or abilities.
    console.warn('Excluded from full estimate (missing details):', id)
    delete full.pokemon[id]
    continue
  }
  p.moves = entry.moves.map(m => m.name).sort()
  p.abilities = entry.abilities.map(a => a.name).sort()
}
console.log('Counts', Object.fromEntries(Object.entries(full).map(([key, value]) => [key, Object.keys(value).length])))
const fullHash = measure('Projected roster (types and rules already in app)', full)

const sample = { pokemon: {}, moves: {}, abilities: {}, items: {} }
for (const trial of trials) {
  for (const side of [trial.attacker, trial.defender]) {
    const id = side.pokemon
    const p = pokemon[id]
    assert(p.statsSynced && !p.mega && !p.isMega, id)
    assert(full.pokemon[id].abilities.includes(side.ability), side.ability)
    assert.deepEqual(p.types, details.pokemon[id].matchup.types)
    sample.pokemon[id] ??= {
      ...pick(p, speciesKeys), typeCount: details.pokemon[id].matchup.types.length, ability: side.ability,
    }
    sample.abilities[side.ability] = pick(abilities[side.ability])
    sample.items[side.item] = pick(items[side.item])
  }
  const id = trial.attacker.pokemon
  assert(details.pokemon[id].moves.some(m => m.name === trial.move && m.verified), trial.move)
  sample.pokemon[id].move = trial.move
  sample.moves[trial.move] = pick(moves[trial.move], moveKeys)
}

// Reference path uses full API records, independent of the offline projection.
function online({ attacker, defender, move }, { doubles, critical, items }) {
  const m = moves[move]
  const side = ({ pokemon: id, ability, item }, statPoints) => ({
    pokemon: pokemon[id], types: [], ability, item: items ? item : null,
    statPoints, natureBoost: {}, hpPct: 100, rank: 0, status: null,
  })
  const a = side(attacker, m.category === 'SPECIAL' ? { specialAttack: 32 } : { attack: 32 })
  const d = side(defender, { hp: 32 })
  const field = { format: doubles ? 'doubles' : 'singles', weather: null, terrain: null,
    sides: { attacker: { helpingHand: false }, defender: { screen: null, friendGuard: false, stealthRock: false } } }
  return calcScenario(makeDamageScenario({ ...a, crit: critical }, d, field, m, {}, { spreadHitsMultiple: true }))
}

const sampleHash = measure('Fixed sample', sample)
const history = process.argv.find(arg => arg.startsWith('--history='))?.slice('--history='.length)
if (history) {
  const observation = { at: new Date().toISOString(), fullHash, sampleHash }
  appendFileSync(history, JSON.stringify(observation) + '\n')
  const rows = readFileSync(history, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const changes = key => rows.filter((row, i) => i && row[key] !== rows[i - 1][key]).length
  console.log(rows.length, 'observations', rows[0].at, 'to', observation.at,
    'changed intervals', { full: changes('fullHash'), sample: changes('sampleHash') })
}
const write = process.argv.includes('--write')
const saved = write ? sample : JSON.parse(readFileSync(file, 'utf8'))
let comparisons = 0
for (const [i, trial] of trials.entries()) {
  for (let flags = 0; flags < 8; flags++) {
    const options = { doubles: !!(flags & 1), critical: !!(flags & 2), items: !!(flags & 4) }
    const { result, error } = calculateTrial(saved, i, options)
    assert(!error, trial.move + ': ' + error)
    const live = online(trial, options)
    assert.deepEqual(result.rolls, live.rolls, JSON.stringify({ trial, options }))
    assert.equal(result.hp, live.hp)
    if (flags === 5) console.log(trial.move, trial.defender.pokemon, JSON.stringify(live.rolls))
    comparisons++
  }
}
assert.deepEqual(saved, sample, 'Public data changed. Review the change and regenerate with --write.')
console.log(comparisons, '× 16 rolls matched', { fullHash, sampleHash })
if (write) writeFileSync(file, JSON.stringify(sample, null, 2) + '\n')
