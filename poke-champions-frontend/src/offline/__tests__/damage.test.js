import { expect, it } from 'vitest'
import { buildOfflinePage } from '../../../scripts/offlineBuild.mjs'
import { getAttackEffectiveness, ALL_TYPES } from '../../utils/teamStats.js'
import { typeEffectiveness, TYPES } from '../../utils/damageCalc.js'
import { calculateTrial, trials } from '../damage/trial.js'
import sample from '../damage/sample.json'

// Captured by check-offline-damage.mjs from the full public records, 2026-12-31.
const reference = [
  [61, 63, 63, 64, 64, 66, 66, 67, 67, 69, 69, 70, 70, 72, 72, 73],
  [146, 148, 150, 152, 154, 156, 158, 160, 160, 162, 164, 166, 168, 170, 172, 174],
  [55, 55, 55, 56, 56, 56, 58, 58, 58, 60, 60, 60, 62, 62, 62, 64],
  Array(16).fill(0),
]

it.each(trials.map((trial, i) => [trial.defender.pokemon, i]))('matches all rolls against %s', (_, i) => {
  expect(calculateTrial(sample, i).result.rolls).toEqual(reference[i])
})

it('uses the same 324 type matchups as the verified offline type checker', () => {
  expect(TYPES).toEqual(ALL_TYPES)
  for (const a of TYPES) for (const d of TYPES) {
    expect(typeEffectiveness(a, [d])).toBe(getAttackEffectiveness(a, d))
  }
})

it('recalculates spread damage, berries, Pixilate, critical hits and Levitate', () => {
  const run = (i, options) => calculateTrial(sample, i, options).result
  expect(run(0).spread).toBe(true)
  expect(run(0, { doubles: false }).min).toBeGreaterThan(run(0).min)
  expect(run(1).berryActivated).toBe(true)
  expect(run(1, { items: false }).max).toBeGreaterThan(run(1).max)
  expect(run(2).moveType).toBe('fairy')
  expect(run(2, { critical: true }).min).toBeGreaterThan(run(2).min)
  expect(run(3).immuneReason).toBe('levitate')
})

it.each([
  ['roster', d => { delete d.pokemon.garchomp }],
  ['roster', d => { d.pokemon.metagross.hp = 0 }],
  ['roster', d => { delete d.pokemon.garchomp.attack }],
  ['types', d => { delete d.pokemon.metagross.types }],
  ['types', d => { d.pokemon.garchomp.types.pop() }],
  ['types', d => { d.pokemon.metagross.types = ['steel', 'steel'] }],
  ['types', d => { d.pokemon.garchomp.types = ['unknown'] }],
  ['types', d => { delete d.moves.earthquake.type }],
  ['move', d => { delete d.moves.earthquake }],
  ['move', d => { d.moves.earthquake.category = 'STATUS' }],
  ['move', d => { d.moves.earthquake.power = null }],
  ['move', d => { delete d.pokemon.garchomp.move }],
  ['ability', d => { delete d.abilities['clear-body'] }],
  ['ability', d => { d.pokemon.metagross.ability = 'levitate' }],
  ['item', d => { delete d.items['shuca-berry'] }],
  ['item', d => { d.items['soft-sand'].japaneseName = '' }],
])('blocks the result on incomplete %s data', (error, corrupt) => {
  const data = structuredClone(sample)
  corrupt(data)
  expect(calculateTrial(data, 0)).toEqual({ error })
  expect(calculateTrial(data, 2).result.rolls).toEqual(reference[2])
})

it('keeps the trial out of the default package and private data out of the preview', async () => {
  const normal = await buildOfflinePage()
  const preview = await buildOfflinePage(true)
  expect(normal).not.toContain('shuca-berry')
  expect(preview).toContain('shuca-berry')
  expect(preview).not.toMatch(/\/api\/roster|poke-champions-team|X-Api-Key|gtag\(|<script [^>]*src=/)
})
