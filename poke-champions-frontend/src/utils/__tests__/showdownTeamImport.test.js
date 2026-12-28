import { describe, expect, it } from 'vitest'
import { apiNameToShowdownSpecies, memberToShowdownPaste } from '../showdownTeamExport'
import { findSpecies, parseShowdownPaste } from '../showdownTeamImport'

// 英文名比照正式站名冊的格式：部分物種帶形態說明，只比對英文名會漏掉 Showdown 的寫法
const roster = [
  ['basculegion-male', 'Basculegion (Male)', 902],
  ['basculegion-female', 'Basculegion (Female)', 902],
  ['meowstic-male', 'Meowstic (Male)', 678],
  ['meowstic-female', 'Meowstic (Female)', 678],
  ['indeedee-male', 'Indeedee (Male)', 876],
  ['indeedee-female', 'Indeedee (Female)', 876],
  ['pyroar-male', 'Pyroar', 668],
  ['aegislash-shield', 'Aegislash', 681],
  ['aegislash-blade', 'Aegislash (Blade Forme)', 681],
  ['gourgeist-average', 'Gourgeist (Medium Variety)', 711],
  ['gourgeist-small', 'Gourgeist (Small Variety)', 711],
  ['lycanroc-midday', 'Lycanroc (Midday Form)', 745],
  ['lycanroc-dusk', 'Lycanroc (Dusk Form)', 745],
  ['mimikyu-disguised', 'Mimikyu', 778],
  ['toxtricity-amped', 'Toxtricity (Amped Form)', 849],
  ['toxtricity-low-key', 'Toxtricity (Low Key Form)', 849],
  ['morpeko-full-belly', 'Morpeko', 877],
  ['palafin-zero', 'Palafin', 964],
  ['palafin-hero', 'Palafin (Hero Form)', 964],
  ['tatsugiri-curly', 'Tatsugiri (Curly Form)', 978],
  ['tatsugiri-droopy', 'Tatsugiri (Droopy Form)', 978],
  ['maushold-family-of-four', 'Maushold', 925],
  ['maushold-family-of-three', 'Maushold', 925],
  ['squawkabilly-green-plumage', 'Squawkabilly', 931],
  ['squawkabilly-yellow-plumage', 'Squawkabilly', 931],
  ['greninja', 'Greninja', 658],
  ['greninja-battle-bond', 'Greninja', 658],
  ['floette-eternal', 'Floette (Eternal Flower)', 670],
  ['vivillon', 'Vivillon', 666],
  ['florges', 'Florges', 671],
  ['furfrou', 'Furfrou', 676],
  ['alcremie', 'Alcremie', 869],
  ['polteageist', 'Polteageist', 855],
  ['sinistcha', 'Sinistcha', 1013],
  ['slowbro', 'Slowbro', 80],
  ['garchomp', 'Garchomp', 445],
  ['garchomp-mega-z', 'Mega Garchomp Z', 445, true],
].map(([apiName, displayName, nationalDexNumber, mega = false]) => ({ apiName, displayName, nationalDexNumber, mega }))

const find = (name) => findSpecies(roster, name)?.apiName ?? null

describe('Showdown 種族名稱比對', () => {
  it.each([
    ['Basculegion', 'basculegion-male'],
    ['Basculegion-F', 'basculegion-female'],
    ['Meowstic', 'meowstic-male'],
    ['Meowstic-F', 'meowstic-female'],
    ['Indeedee', 'indeedee-male'],
    ['Indeedee-F', 'indeedee-female'],
    ['Pyroar', 'pyroar-male'],
    ['Aegislash', 'aegislash-shield'],
    ['Gourgeist', 'gourgeist-average'],
    ['Lycanroc', 'lycanroc-midday'],
    ['Mimikyu', 'mimikyu-disguised'],
    ['Toxtricity', 'toxtricity-amped'],
    ['Morpeko', 'morpeko-full-belly'],
    ['Palafin', 'palafin-zero'],
    ['Tatsugiri', 'tatsugiri-curly'],
    ['Maushold-Four', 'maushold-family-of-four'],
    ['Greninja-Bond', 'greninja-battle-bond'],
  ])('預設形態與性別形態：%s → %s', (name, apiName) => {
    expect(find(name)).toBe(apiName)
  })

  it('非預設形態與本站舊的匯出寫法照樣讀得到', () => {
    expect(find('Lycanroc-Dusk')).toBe('lycanroc-dusk')
    expect(find('Tatsugiri-Droopy')).toBe('tatsugiri-droopy')
    expect(find('Greninja')).toBe('greninja')
    expect(find('Basculegion-Male')).toBe('basculegion-male')
    expect(find('Basculegion-M')).toBe('basculegion-male')
    expect(find('Maushold-Family-Of-Three')).toBe('maushold-family-of-three')
  })

  it('名冊沒有的羽毛顏色，對到能力與特性相同的那一筆', () => {
    expect(find('Squawkabilly')).toBe('squawkabilly-green-plumage')
    expect(find('Squawkabilly-Blue')).toBe('squawkabilly-green-plumage')
    expect(find('Squawkabilly-Yellow')).toBe('squawkabilly-yellow-plumage')
    expect(find('Squawkabilly-White')).toBe('squawkabilly-yellow-plumage')
  })

  it.each([
    ['Vivillon-Fancy', 'vivillon'],
    ['Vivillon-High Plains', 'vivillon'],
    ['Florges-Blue', 'florges'],
    ['Furfrou-La Reine', 'furfrou'],
    ['Alcremie-Ruby-Cream', 'alcremie'],
    ['Polteageist-Antique', 'polteageist'],
    ['Sinistcha-Masterpiece', 'sinistcha'],
  ])('只有外觀不同的形態：%s → %s', (name, apiName) => {
    expect(find(name)).toBe(apiName)
  })

  it('Mega 回退為基礎形態，包含 Mega Z 與性別形態', () => {
    expect(find('Garchomp-Mega-Z')).toBe('garchomp')
    expect(find('Meowstic-M-Mega')).toBe('meowstic-male')
    expect(find('Meowstic-F-Mega')).toBe('meowstic-female')
    expect(find('Floette-Mega')).toBe('floette-eternal')
  })

  it('能力不同的形態不在名冊時，不會誤認成原本的形態', () => {
    expect(find('Slowbro-Galar')).toBeNull()
    expect(find('不存在')).toBeNull()
    expect(find('')).toBeNull()
  })

  it('整段貼上：性別標記、暱稱與道具都不影響種族', () => {
    const text = [
      'Basculegion (M) @ Choice Scarf\nAbility: Adaptability\nAdamant Nature\n- Wave Crash',
      'Ghosty (Basculegion-F) (F) @ Life Orb\nAbility: Adaptability\n- Shadow Ball',
      'Indeedee-F (F) @ Psychic Seed\nAbility: Psychic Surge\n- Follow Me',
    ].join('\n\n')
    expect(parseShowdownPaste(text).map((e) => find(e.species))).toEqual([
      'basculegion-male', 'basculegion-female', 'indeedee-female',
    ])
  })
})

describe('匯出後再匯入', () => {
  it('匯出 Showdown 認得的名稱', () => {
    expect(memberToShowdownPaste({ pokemon: { apiName: 'basculegion-male' } }).split('\n')[0]).toBe('Basculegion')
    expect(apiNameToShowdownSpecies('indeedee-female')).toBe('Indeedee-F')
    expect(apiNameToShowdownSpecies('maushold-family-of-four')).toBe('Maushold-Four')
  })

  it('回到同一筆；三隻家庭例外，因為名冊裡兩種家庭的英文名相同', () => {
    const changed = roster
      .filter((p) => !p.mega)
      .filter((p) => find(apiNameToShowdownSpecies(p.apiName)) !== p.apiName)
      .map((p) => p.apiName)
    expect(changed).toEqual(['maushold-family-of-three'])
  })
})
