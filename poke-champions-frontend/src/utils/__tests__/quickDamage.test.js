import { describe, expect, it } from 'vitest'
import { readSpread, attackChoices, quickProfile, calculateMatchup, fillOpponents } from '../quickDamage'
import { calcScenario } from '../damageScenario'
import { makeDamageScenario, withPercent } from '../damageInputs'

const shark = { apiName: 'garchomp', hp: 108, attack: 130, defense: 95, specialAttack: 80, specialDefense: 85, speed: 102, types: ['dragon', 'ground'] }
const cat = { apiName: 'incineroar', hp: 95, attack: 115, defense: 90, specialAttack: 80, specialDefense: 90, speed: 60, types: ['fire', 'dark'] }
const roll = { spreads: [{ statPoints: { hp: 2, atk: 32, spe: 32 } }], natures: [{ name: 'Jolly' }] }
const row = { items: [{ itemLabel: 'Life Orb' }], abilities: [{ abilityName: 'Rough Skin' }], moves: [{ moveName: 'Protect' }, { moveName: 'Earthquake' }] }
const eq = { name: 'earthquake', category: 'PHYSICAL', type: 'ground', power: 100 }
const claw = { ...eq, name: 'dragon-claw', type: 'dragon', power: 80 }
const atk = quickProfile({ pokemon: shark, row, roll, side: 'attacker' })
const def = quickProfile({ pokemon: cat, side: 'defender' })
const field = { format: 'doubles', spreadHitsMultiple: true, sides: { attacker: {}, defender: {} } }

describe('Quick damage builds', () => {
  it('uses ranked moves, items and abilities with a validated doubles spread', () => {
    expect(atk).toMatchObject({ nature: 'jolly', source: 'observed', box: {
      statPoints: { hp: 2, attack: 32, speed: 32, defense: 0 },
      natureBoost: { speed: 1, specialAttack: -1 }, item: 'life-orb', ability: 'rough-skin',
    } })
  })
  it('rejects empty, negative, fractional and over-budget spreads', () => {
    for (const statPoints of [{}, { hp: -1 }, { atk: 32.5 }, { atk: 33 }, { atk: 32, hp: 32, spe: 3 }]) {
      expect(readSpread({ ...roll, spreads: [{ statPoints }] })).toBeNull()
    }
    expect(readSpread({ ...roll, natures: [] })).toBeNull()
  })
  it('falls back to the advisor spread for missing statistics', () => {
    expect(def.source).toBe('estimate')
    expect(def.box.statPoints).toMatchObject({ attack: 32, hp: 32 })
    expect(def.box.item).toBeNull()
  })
  it('keeps team data, including empty items and zero investments, ahead of usage', () => {
    const team = { nature: 'adamant', statPoints: { attack: 28 }, moves: [claw] }
    const result = quickProfile({ pokemon: shark, row, roll, team, side: 'attacker' })
    expect(result).toMatchObject({ source: 'team', popular: ['dragon-claw'], box: {
      statPoints: { attack: 28, speed: 0 }, item: null, ability: null,
    } })
  })
  it('does not give Mega forms a second item or a base ability', () => {
    const result = quickProfile({ pokemon: { ...shark, mega: true }, row, megaAbility: { name: 'sand-force' }, side: 'attacker' })
    expect(result.box).toMatchObject({ item: null, ability: 'sand-force' })
  })
  it('keeps only distinct learnable attacks and matches metadata across naming conventions', () => {
    const protect = { name: 'protect', type: 'normal', category: 'STATUS', power: 0 }
    const toss = { ...eq, name: 'seismic-toss', type: 'fighting', power: null }
    const result = attackChoices([protect, eq, claw, toss], ['Protect', 'Dragon Claw', 'dragon_claw', 'Surf', 'Seismic Toss'])
    expect(result.count).toBe(2)
    expect(result.choices).toEqual([claw, toss, eq])
    expect(attackChoices([claw, eq]).choices).toEqual([eq, claw])
  })
})

describe('One attack against multiple opponents', () => {
  it('fills only empty slots without mutating existing slots or duplicating targets', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ apiName: String(i) }))
    const slots = [null, cat, null, null, null, null]
    expect(fillOpponents(slots, [cat, six[0], ...six])).toEqual([six[0], cat, ...six.slice(1, 5)])
    expect(fillOpponents(slots, [cat])).toEqual(slots)
    expect(slots[0]).toBeNull()
  })
  it('matches advanced damage rolls, percentages and KO odds with the same configuration', () => {
    const a = makeDamageScenario(atk.box, def.box, field, eq, { hits: null, moveCondition: false, rageFistHits: 0 })
    const result = calculateMatchup(atk.box, def.box, eq, field)
    expect(result).toEqual(withPercent(calcScenario(a)))
    expect(result.pctMax).toBeGreaterThan(result.pctMin)
    expect(result.ko).toBeTruthy()
  })
  it('distinguishes missing type data from true immunity', () => {
    expect(calculateMatchup(atk.box, { ...def.box, types: [] }, eq, field)).toBeNull()
    const flying = { ...def.box, types: ['flying'] }
    const rows = [def.box, flying, def.box].map(d => calculateMatchup(atk.box, d, eq, field))
    expect(rows[1]).toMatchObject({ immune: true, pctMin: 0, pctMax: 0, ko: null })
    expect(rows[0]).toEqual(rows[2])
    expect(rows[0].max).toBeGreaterThan(0)
  })
  it('uses doubles spread reduction only for multiple targets', () => {
    const multi = calculateMatchup(atk.box, def.box, eq, field)
    const one = calculateMatchup(atk.box, def.box, eq, { ...field, spreadHitsMultiple: false })
    const single = calculateMatchup(atk.box, def.box, eq, { ...field, format: 'singles' })
    expect(one.rolls).toEqual(single.rolls)
    expect(multi.max).toBeLessThan(one.max)
  })
  it('applies the same weather to every target', () => {
    const fire = { ...eq, name: 'fire-punch', power: 75, type: 'fire' }
    for (const target of [def.box, atk.box]) {
      const weather = w => calculateMatchup(atk.box, target, fire, { ...field, weather: w })
      expect(weather('sun').min).toBeGreaterThan(weather('rain').max)
    }
  })
})
