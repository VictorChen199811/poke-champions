import { describe, expect, it } from 'vitest'
import {
  buildCardMembers, cardStatRows, teamWeaknesses, cardPokemonName, natureTrend, moveTypeOf, shareCardFileName, needsFormLookup, typeColor,
} from '../teamShareCard'

function member(overrides = {}) {
  return {
    pokemon: { apiName: 'garchomp', nationalDexNumber: 445 },
    types: ['dragon', 'ground'],
    ability: { name: 'rough-skin' },
    nature: 'jolly',
    statPoints: { hp: 2, attack: 32, defense: 0, specialAttack: 0, specialDefense: 0, speed: 32 },
    moves: [{ name: 'earthquake', type: 'ground' }, null, null, null],
    heldItem: { name: 'focus-sash' },
    ...overrides,
  }
}

describe('buildCardMembers', () => {
  it('always returns six slots, filled members first', () => {
    const cards = buildCardMembers([{ pokemon: null }, member(), { pokemon: null }])
    expect(cards).toHaveLength(6)
    expect(cards[0].pokemon.apiName).toBe('garchomp')
    expect(cards.slice(1)).toEqual([null, null, null, null, null])
  })

  it('handles an empty or missing team', () => {
    expect(buildCardMembers([])).toEqual([null, null, null, null, null, null])
    expect(buildCardMembers(undefined)).toHaveLength(6)
  })

  it('keeps at most six members', () => {
    const cards = buildCardMembers(Array.from({ length: 8 }, () => member()))
    expect(cards).toHaveLength(6)
    expect(cards.every(Boolean)).toBe(true)
  })

  it('pads moves to four and tolerates missing fields', () => {
    const [card] = buildCardMembers([member({ moves: [{ name: 'protect', type: 'normal' }], heldItem: null, ability: null, statPoints: undefined, nature: 'not-a-nature' })])
    expect(card.moves).toEqual([{ name: 'protect', type: 'normal' }, null, null, null])
    expect(card.heldItem).toBeNull()
    expect(card.ability).toBeNull()
    expect(card.nature).toBeNull()
    expect(card.hasSpread).toBe(false)
    expect(card.stats.map((s) => s.points)).toEqual([0, 0, 0, 0, 0, 0])
    expect(card.stats.every((s) => s.trend === '')).toBe(true)
  })

  it('lists stat points in H A B C D S order with nature trends', () => {
    const [card] = buildCardMembers([member()])
    expect(card.stats.map((s) => s.key)).toEqual(['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed'])
    expect(card.stats.map((s) => s.points)).toEqual([2, 32, 0, 0, 0, 32])
    expect(card.stats.map((s) => s.trend)).toEqual(['', '', '', 'down', '', 'up'])
  })

  it('hides the spread and neutral nature when no stat points are set', () => {
    const noPoints = { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 }
    const [imported] = buildCardMembers([member({ statPoints: noPoints, nature: 'serious' })])
    expect(imported.hasSpread).toBe(false)
    expect(imported.nature).toBeNull()
    // 只選了性格、還沒分配努力值：仍然顯示
    const [natureOnly] = buildCardMembers([member({ statPoints: noPoints, nature: 'jolly' })])
    expect(natureOnly.hasSpread).toBe(true)
    expect(natureOnly.nature).toBe('jolly')
    // 有努力值、性格無補正：性格照樣顯示
    const [neutral] = buildCardMembers([member({ nature: 'serious' })])
    expect(neutral.hasSpread).toBe(true)
    expect(neutral.nature).toBe('serious')
  })

  it('shows the mega form when displayPokemon is given', () => {
    const mega = { apiName: 'charizard-mega-x', nationalDexNumber: 6, isMega: true }
    const [card] = buildCardMembers([member({ pokemon: { apiName: 'charizard', nationalDexNumber: 6 }, displayPokemon: mega, types: ['fire', 'dragon'] })])
    expect(card.pokemon).toBe(mega)
    expect(card.isMega).toBe(true)
    expect(buildCardMembers([member()])[0].isMega).toBe(false)
  })

  it('marks matching Mega Stones even when the displayed Pokémon is still the base form', () => {
    const base = member().pokemon
    const cards = buildCardMembers([
      member({ displayPokemon: base, heldItem: { name: 'garchompite' } }),
      member({ heldItem: { name: 'garchompite-z' } }),
      member({ heldItem: { displayName: 'Garchompite Z' } }),
      member({ heldItem: { name: 'froslassite' } }),
      member({ heldItem: { name: 'eviolite' } }),
      member({ heldItem: null }),
    ])
    expect(cards.map(m => m.isMega)).toEqual([true, true, true, false, false, false])
    expect(cards[0].pokemon).toBe(base)
  })

  it('normalizes type objects and casing', () => {
    const [card] = buildCardMembers([member({ types: [{ name: 'Dragon' }, 'GROUND'] })])
    expect(card.types).toEqual(['dragon', 'ground'])
  })
})

describe('cardStatRows', () => {
  it('defaults to all six stats, but keeps only investments on posters', () => {
    const [m] = buildCardMembers([member()])
    expect(cardStatRows(m)).toEqual([m.stats])
    const [row] = cardStatRows(m, 'poster')
    expect(row.map(s => s.key)).toEqual(['hp', 'attack', 'speed'])
    expect(row[2].trend).toBe('up')
  })

  it('fits a six-way spread into two poster rows in stat order', () => {
    const statPoints = { hp: 12, attack: 10, defense: 10, specialAttack: 10, specialDefense: 10, speed: 14 }
    const [m] = buildCardMembers([member({ statPoints })])
    const rows = cardStatRows(m, 'poster')
    expect(rows.map(row => row.length)).toEqual([3, 3])
    expect(rows.flat()).toEqual(m.stats)
  })

  it('omits empty rows while keeping nature-only modifiers on the arena card', () => {
    const [m, imported] = buildCardMembers([member({ statPoints: {} }), member({ statPoints: {}, nature: null })])
    expect(cardStatRows(m, 'poster')).toEqual([])
    expect(cardStatRows(m, 'arena')).toEqual([m.stats])
    expect(cardStatRows(imported, 'arena')).toEqual([])
  })
})

describe('teamWeaknesses', () => {
  const team = buildCardMembers([
    member(), // dragon/ground：冰 ×4、龍、妖精
    member({ pokemon: { apiName: 'dragonite' }, types: ['dragon', 'flying'], ability: null }), // 冰 ×4、岩、龍、妖精
    member({ pokemon: { apiName: 'tyranitar' }, types: ['rock', 'dark'], ability: null }), // 格鬥 ×4、妖精、水、草、地面、蟲、鋼
  ])

  it('lists types that two or more members are weak to, most shared first', () => {
    const result = teamWeaknesses(team)
    expect(result[0]).toEqual({ type: 'fairy', count: 3 })
    expect(result.map((w) => w.type)).toContain('ice')
    expect(result.every((w) => w.count >= 2)).toBe(true)
    expect(result.length).toBeLessThanOrEqual(4)
  })

  it('respects the limit', () => {
    expect(teamWeaknesses(team, 1)).toEqual([{ type: 'fairy', count: 3 }])
  })

  it('returns nothing for a single member or an empty team', () => {
    expect(teamWeaknesses(buildCardMembers([member()]))).toEqual([])
    expect(teamWeaknesses(buildCardMembers([]))).toEqual([])
  })

  it('takes abilities into account', () => {
    const base = [
      member({ pokemon: { apiName: 'gengar' }, types: ['ghost', 'poison'], ability: null }),
      member({ pokemon: { apiName: 'tyranitar' }, types: ['rock', 'dark'], ability: null }),
    ]
    expect(teamWeaknesses(buildCardMembers(base)).map((w) => w.type)).toContain('ground')
    const levitating = [{ ...base[0], ability: { name: 'levitate' } }, base[1]]
    expect(teamWeaknesses(buildCardMembers(levitating)).map((w) => w.type)).not.toContain('ground')
  })
})

describe('helpers', () => {
  it('natureTrend ignores HP and neutral natures', () => {
    expect(natureTrend('adamant', 'attack')).toBe('up')
    expect(natureTrend('adamant', 'specialAttack')).toBe('down')
    expect(natureTrend('adamant', 'hp')).toBe('')
    expect(natureTrend('serious', 'attack')).toBe('')
    expect(natureTrend(undefined, 'attack')).toBe('')
  })

  it('moveTypeOf reads string and object types', () => {
    expect(moveTypeOf({ type: 'Fire' })).toBe('fire')
    expect(moveTypeOf({ type: { name: 'water' } })).toBe('water')
    expect(moveTypeOf({ typeName: 'ice' })).toBe('ice')
    expect(moveTypeOf(null)).toBe('')
  })

  it('shareCardFileName uses a UTC timestamp', () => {
    expect(shareCardFileName(new Date('2026-12-13T08:09:10Z'))).toBe('poke-champions-team-20261213080910.png')
  })

  it('needsFormLookup is true for megas and alternate forms only', () => {
    expect(needsFormLookup({ apiName: 'garchomp', formId: '0445-0' })).toBe(false)
    expect(needsFormLookup({ apiName: 'garchomp' })).toBe(false)
    expect(needsFormLookup({ apiName: 'tauros-paldea-blaze-breed', formId: '0128-2' })).toBe(true)
    expect(needsFormLookup({ apiName: 'charizard-mega-x', isMega: true })).toBe(true)
    expect(needsFormLookup(null)).toBe(false)
  })

  it('cardPokemonName adds the Mega prefix and variant in Japanese only', () => {
    const megaY = { apiName: 'charizard-mega-y', isMega: true }
    expect(cardPokemonName(megaY, 'リザードン', 'ja')).toBe('メガリザードンY')
    expect(cardPokemonName({ apiName: 'absol-mega', isMega: true }, 'アブソル', 'ja')).toBe('メガアブソル')
    expect(cardPokemonName(megaY, 'メガリザードンY', 'ja')).toBe('メガリザードンY')
    expect(cardPokemonName(megaY, 'Mega Charizard y', 'en')).toBe('Mega Charizard Y')
    expect(cardPokemonName(megaY, '超級噴火龍Ｙ', 'zh-TW')).toBe('超級噴火龍Ｙ')
    expect(cardPokemonName({ apiName: 'galley' }, 'Galley', 'en')).toBe('Galley')
    expect(cardPokemonName({ apiName: 'charizard' }, 'リザードン', 'ja')).toBe('リザードン')
    expect(cardPokemonName({ apiName: 'charizard' }, '', 'ja')).toBe('charizard')
  })

  it('typeColor falls back for unknown types', () => {
    expect(typeColor('fire').bg).toBe('#ff9741')
    expect(typeColor('???').fg).toBe('#ffffff')
  })
})
