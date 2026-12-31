// Optional release check. No API responses or keys are written into the build.
import assert from 'node:assert/strict'
import { loadEnv } from 'vite'
import { ALL_TYPES, getAttackEffectiveness } from '../src/utils/teamStats.js'
import { dataVersion, messages } from './typeData.mjs'

const env = loadEnv('production', process.cwd(), 'VITE_')
const root = env.VITE_API_BASE_URL.replace(/\/$/, '') + '/api/roster/types'
async function get(path) {
  const res = await fetch(root + path, {
    headers: env.VITE_API_KEY ? { 'X-Api-Key': env.VITE_API_KEY } : {},
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw new Error(`Roster ${path} HTTP ${res.status}`)
  return res.json()
}

const roster = await get('')
assert.deepEqual(roster.map(type => type.name).sort(), [...ALL_TYPES].sort())
for (const { name, chineseName, japaneseName } of roster) {
  assert.equal(messages.en.pokemon.types[name].toLowerCase(), name)
  assert.equal(messages['zh-TW'].pokemon.types[name], chineseName, name)
  assert.equal(messages.ja.pokemon.types[name], japaneseName, name)
  const { type, attackingEffects } = await get('/' + name + '/effectiveness')
  assert.equal(type, name)
  // TypeSyncService stores only non-neutral matchups.
  const effects = new Map(attackingEffects.map(row => [row.defendingType, row.multiplier]))
  assert.equal(effects.size, attackingEffects.length)
  for (const def of effects.keys()) assert(ALL_TYPES.includes(def))
  for (const def of ALL_TYPES) {
    assert.equal(getAttackEffectiveness(name, def), effects.has(def) ? effects.get(def) : 1, name + ' → ' + def)
  }
}
console.log(`Type data ${dataVersion} matches public roster (54 labels, 324 multipliers)`)
