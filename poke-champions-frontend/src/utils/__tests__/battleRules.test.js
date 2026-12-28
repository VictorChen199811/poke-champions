import { describe, it, expect } from 'vitest'
import {
  defenseMultipliers, applyAbilityToMatchupProfile, groupDefenseMultipliers,
  resolveEffectivePokemon, buildMegaCandidatesByDex, isKnownStatusMove, isDamagingMove, abilityKey,
} from '../battleRules.js'
import { getDefenseMultipliers } from '../../composables/useTeamStore.js'

describe('特性修正防禦相性', () => {
  it('飄浮的水洗洛托姆：地面變無效，草仍是弱點', () => {
    const m = defenseMultipliers(['electric', 'water'], { name: 'levitate' })
    expect(m.ground).toBe(0)
    expect(m.grass).toBe(2)
  })

  it('沒有相關特性時與純屬性結果相同', () => {
    expect(defenseMultipliers(['fire'], { name: 'blaze' })).toEqual(getDefenseMultipliers(['fire']))
  })

  it('特性名稱大小寫、空白、連字號都能辨識', () => {
    expect(abilityKey({ name: 'Water Absorb' })).toBe('waterabsorb')
    expect(abilityKey('flash-fire')).toBe('flashfire')
  })

  it('applyAbilityToMatchupProfile 把地面從弱點移到無效，並標示 byAbility', () => {
    const profile = { apiName: 'rotom-wash', ...groupDefenseMultipliers(getDefenseMultipliers(['electric', 'water'])) }
    expect(profile.weaknesses.map((x) => x.type)).toContain('ground')
    const adj = applyAbilityToMatchupProfile(profile, { name: 'levitate' })
    expect(adj.weaknesses.map((x) => x.type)).not.toContain('ground')
    expect(adj.immunities).toEqual([{ type: 'ground', multiplier: 0, byAbility: true }])
    expect(adj.apiName).toBe('rotom-wash')
  })

  it('厚脂肪讓火、冰減半', () => {
    const m = defenseMultipliers(['grass'], 'thick-fat')
    expect(m.fire).toBe(1)
    expect(m.ice).toBe(1)
  })
})

describe('Mega 石換型態', () => {
  const charizard = { apiName: 'charizard', nationalDexNumber: 6 }
  const megaX = { apiName: 'charizard-mega-x', nationalDexNumber: 6, isMega: true }
  const megaY = { apiName: 'charizard-mega-y', nationalDexNumber: 6, isMega: true }
  const byDex = buildMegaCandidatesByDex([charizard, megaX, megaY])

  it('持有噴火龍石X → Mega 噴火龍X', () => {
    expect(resolveEffectivePokemon({ pokemon: charizard, heldItem: { name: 'charizardite-x' } }, byDex)).toBe(megaX)
  })

  it('烈咬陸鯊進化石與進化石 Z 各自對應正確型態，缺少 Z 時不套用一般 Mega', () => {
    const pokemon = { apiName: 'garchomp', nationalDexNumber: 445 }
    const mega = { ...pokemon, apiName: 'garchomp-mega', isMega: true }
    const megaZ = { ...mega, apiName: 'garchomp-mega-z' }
    const forms = buildMegaCandidatesByDex([megaZ, mega])
    const withZ = { pokemon, heldItem: { name: 'garchompite-z' } }
    expect(resolveEffectivePokemon(withZ, forms)).toBe(megaZ)
    expect(resolveEffectivePokemon(withZ, buildMegaCandidatesByDex([mega]))).toBe(pokemon)
    const normal = { pokemon, heldItem: { name: 'garchompite' } }
    expect(resolveEffectivePokemon(normal, forms)).toBe(mega)
    expect(resolveEffectivePokemon(normal, buildMegaCandidatesByDex([megaZ]))).toBe(pokemon)
  })

  it('沒持有 Mega 石 → 原型', () => {
    expect(resolveEffectivePokemon({ pokemon: charizard, heldItem: { name: 'leftovers' } }, byDex)).toBe(charizard)
  })

  it('別人的 Mega 石不會觸發', () => {
    expect(resolveEffectivePokemon({ pokemon: charizard, heldItem: { name: 'venusaurite' } }, byDex)).toBe(charizard)
  })
})

describe('變化招判斷', () => {
  it('隱形岩是變化招，不算攻擊', () => {
    const sr = { name: 'stealth-rock', type: 'rock', category: 'STATUS', power: null }
    expect(isKnownStatusMove(sr)).toBe(true)
    expect(isDamagingMove(sr)).toBe(false)
  })

  it('資料不完整（沒有分類與威力）時不當成變化招', () => {
    expect(isKnownStatusMove({ name: 'mystery', type: 'fire' })).toBe(false)
  })

  it('物理招不是變化招', () => {
    expect(isKnownStatusMove({ type: 'ground', category: 'PHYSICAL', power: 100 })).toBe(false)
  })
})
