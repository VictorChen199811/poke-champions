import { expect, it } from 'vitest'
import { dataVersion, typeDataVersion, messages } from '../../../scripts/typeData.mjs'
import { ALL_TYPES, getAttackEffectiveness } from '../../utils/teamStats.js'

it('pins the three languages and 18×18 chart verified by scripts/check-type-data.mjs', () => {
  expect(dataVersion).toBe('ab3aaf9c')
  const renamed = structuredClone(messages)
  renamed.ja.pokemon.types.fire += '!'
  expect(typeDataVersion(ALL_TYPES, renamed, getAttackEffectiveness)).not.toBe(dataVersion)
  expect(typeDataVersion(ALL_TYPES, messages, () => 1)).not.toBe(dataVersion)
})

it('rejects incomplete, duplicate and out-of-range data before packaging', () => {
  const invalid = structuredClone(messages)
  delete invalid.en.pokemon.types.ice
  expect(() => typeDataVersion(ALL_TYPES, invalid, getAttackEffectiveness)).toThrow(/en/)
  expect(() => typeDataVersion([...ALL_TYPES.slice(1), 'ice'], messages, getAttackEffectiveness)).toThrow(/unique/)
  expect(() => typeDataVersion(ALL_TYPES, messages, () => 4)).toThrow(/chart/)
})
