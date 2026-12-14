import { describe, it, expect } from 'vitest'
import { buildPokemonByLimitlessSlugMap, genderShortSlug } from '../limitlessSpeciesId'

describe('buildPokemonByLimitlessSlugMap', () => {
  const roster = [
    { apiName: 'indeedee-male', chineseName: '愛管侍' },
    { apiName: 'indeedee-female', chineseName: '愛管侍' },
    { apiName: 'basculegion-female', chineseName: '幽尾玄魚' },
    { apiName: 'garchomp', chineseName: '烈咬陸鯊' },
  ]

  it('Limitless 的 -f / -m 短後綴對到雌雄形態', () => {
    const map = buildPokemonByLimitlessSlugMap(roster)
    expect(map.get('indeedee-f')).toBe(roster[1])
    expect(map.get('indeedee-m')).toBe(roster[0])
    expect(map.get('basculegion-f')).toBe(roster[2])
    expect(map.get('indeedee-female')).toBe(roster[1])
  })

  it('沒有性別後綴的物種不受影響', () => {
    expect(genderShortSlug('garchomp')).toBe('')
    expect(genderShortSlug('meowstic-female')).toBe('meowstic-f')
  })
})
