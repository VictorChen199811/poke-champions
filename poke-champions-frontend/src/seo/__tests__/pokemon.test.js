import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import zhTW from '../../i18n/locales/zh-TW.json'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'
import { LOCALES, ORIGIN, createTranslator } from '../site.js'
import {
  describePokemonPage,
  expandPokemonDetailsBatch,
  fill,
  pokemonNameFor,
  pokemonSeoText,
  relatedPokemon,
  speedRank,
  totalRank,
  typeSlugs,
  uniqueByApiName,
} from '../pokemon.js'
import { renderPokemonPage } from '../../../scripts/seoBuild.mjs'

const messages = { 'zh-TW': zhTW, en, ja }
const t = Object.fromEntries(LOCALES.map((l) => [l, createTranslator(messages[l])]))
const template = readFileSync(resolve(import.meta.dirname, '../../../index.html'), 'utf8')

const mon = (apiName, stats, extra = {}) => ({
  apiName,
  formId: `${apiName}-000`,
  displayName: apiName,
  statsSynced: true,
  hp: 80, attack: 80, defense: 80, specialAttack: 80, specialDefense: 80, speed: 80,
  types: ['normal'],
  ...stats,
  ...extra,
})

const garchomp = mon('garchomp', { hp: 108, attack: 130, defense: 95, specialAttack: 80, specialDefense: 85, speed: 102 }, {
  displayName: 'Garchomp', chineseName: '烈咬陸鯊', japaneseName: 'ガブリアス', types: ['dragon', 'ground'],
})
const matchup = {
  quadWeaknesses: [{ type: 'ice', multiplier: 4 }],
  weaknesses: [{ type: 'dragon', multiplier: 2 }, { type: 'fairy', multiplier: 2 }],
  resistances: [{ type: 'fire', multiplier: 0.5 }],
  immunities: [{ type: 'electric', multiplier: 0 }],
}
const abilities = [
  { name: 'sand-veil', displayName: 'Sand Veil', chineseName: '沙隱', japaneseName: 'すながくれ', japaneseDescription: '説明A' },
  { name: 'rough-skin', displayName: 'Rough Skin', chineseName: '粗糙皮膚', japaneseName: 'さめはだ', hidden: true },
]
const moves = [
  { name: 'earthquake', displayName: 'Earthquake', japaneseName: 'じしん', type: 'ground', category: 'PHYSICAL', power: 100, accuracy: 100 },
  { name: 'protect', displayName: 'Protect', japaneseName: 'まもる', type: 'normal', category: 'STATUS', power: null, accuracy: null },
]
const full = { pokemon: garchomp, matchup, moves, abilities }

describe('標題與摘要', () => {
  it('資料齊全時依資料組出日文標題與摘要', () => {
    const text = pokemonSeoText({ ...full, locale: 'ja', t: t.ja })
    expect(text.title).toBe('ガブリアスの種族値・弱点・覚える技｜ポケモンチャンピオンズ')
    expect(text.heading).toBe('ガブリアスの種族値・弱点・覚える技')
    expect(text.description).toBe(
      'ガブリアス（ドラゴン・じめんタイプ）の対戦データ。種族値合計600、素早さ102。弱点はこおり（4倍）・ドラゴン・フェアリー。特性はすながくれ・さめはだ。覚える技は2種類。',
    )
  })

  it('三個語言的文字範本都能代入，沒有殘留的 %變數%', () => {
    for (const locale of LOCALES) {
      const text = pokemonSeoText({ ...full, locale, t: t[locale] })
      expect(`${text.title}${text.heading}${text.description}`, locale).not.toMatch(/%\w+%|seo\.pokemon\./)
    }
    expect(pokemonSeoText({ ...full, locale: 'en', t: t.en }).description).toBe(
      'Battle data for Garchomp (Dragon, Ground). Base stat total 600, Speed 102. Weak to Ice (4×), Dragon, Fairy. Abilities: Sand Veil, Rough Skin. Learns 2 moves.',
    )
  })

  it('vue-i18n 會原樣回傳範本，瀏覽器端和建置端產生相同文字', () => {
    const i18n = createI18n({ legacy: false, locale: 'ja', messages })
    for (const locale of LOCALES) {
      i18n.global.locale.value = locale
      expect(pokemonSeoText({ ...full, locale, t: i18n.global.t })).toEqual(pokemonSeoText({ ...full, locale, t: t[locale] }))
    }
  })

  it('沒有的資料不寫進標題與摘要', () => {
    const noStats = { ...garchomp, statsSynced: false }
    const onlyMoves = pokemonSeoText({ pokemon: noStats, matchup: null, moves, abilities: [], locale: 'ja', t: t.ja })
    expect(onlyMoves.title).toBe('ガブリアスの覚える技｜ポケモンチャンピオンズ')
    expect(onlyMoves.description).toBe('ガブリアス（ドラゴン・じめんタイプ）の対戦データ。覚える技は2種類。')

    const nothing = pokemonSeoText({ pokemon: { ...noStats, types: [] }, matchup: null, moves: [], abilities: [], locale: 'ja', t: t.ja })
    expect(nothing.title).toBe('ガブリアス｜ポケモンチャンピオンズ')
    expect(nothing.heading).toBe('ガブリアス')
    expect(nothing.description).toBe('ガブリアスの対戦データ。')
  })

  it('沒有弱點的寶可夢不提弱點', () => {
    const text = pokemonSeoText({ ...full, matchup: { resistances: matchup.resistances }, locale: 'ja', t: t.ja })
    expect(text.title).toBe('ガブリアスの種族値・覚える技｜ポケモンチャンピオンズ')
    expect(text.description).not.toContain('弱点')
  })
})

describe('型態名稱', () => {
  const name = (apiName, japaneseName, locale = 'ja', extra = {}) => pokemonNameFor({ apiName, japaneseName, ...extra }, locale)

  it('日文補上メガ與型態，不同型態不會同名', () => {
    expect(name('garchomp', 'ガブリアス')).toBe('ガブリアス')
    expect(name('garchomp-mega', 'ガブリアス')).toBe('メガガブリアス')
    expect(name('charizard-mega-x', 'リザードン')).toBe('メガリザードンＸ')
    expect(name('charizard-mega-y', 'リザードン')).toBe('メガリザードンＹ')
    expect(name('garchomp-mega-z', 'ガブリアス')).toBe('メガガブリアスＺ')
    expect(name('meganium', 'メガニウム')).toBe('メガニウム')
    expect(name('meganium-mega', 'メガニウム')).toBe('メガメガニウム')
    expect(name('raichu-alola', 'ライチュウ')).toBe('ライチュウ（アローラのすがた）')
    expect(name('rotom-wash', 'ロトム')).toBe('ウォッシュロトム')
    expect(name('lycanroc-dusk', 'ルガルガン')).toBe('ルガルガン（たそがれのすがた）')
  })

  it('特殊なすがたの表記', () => {
    const cases = [
      ['greninja-battle-bond', 'ゲッコウガ', 'ゲッコウガ（きずなへんげ）'],
      ['maushold-family-of-three', 'イッカネズミ', 'イッカネズミ（３びきかぞく）'],
      ['maushold-family-of-four', 'イッカネズミ', 'イッカネズミ（４ひきかぞく）'],
      // 名冊裡只有一種すがた的種族不加標籤，標題維持一般搜尋用的名稱
      ['aegislash-shield', 'ギルガルド', 'ギルガルド'],
      ['mimikyu-disguised', 'ミミッキュ', 'ミミッキュ'],
      ['morpeko-full-belly', 'モルペコ', 'モルペコ'],
      ['palafin-zero', 'イルカマン', 'イルカマン（ナイーブフォルム）'],
      ['palafin-hero', 'イルカマン', 'イルカマン（マイティフォルム）'],
      ['floette-eternal', 'フラエッテ', 'フラエッテ（えいえんのはな）'],
      ['rotom-heat', 'ロトム', 'ヒートロトム'],
      ['rotom-wash', 'ロトム', 'ウォッシュロトム'],
      ['rotom-frost', 'ロトム', 'フロストロトム'],
      ['rotom-fan', 'ロトム', 'スピンロトム'],
      ['rotom-mow', 'ロトム', 'カットロトム'],
    ]
    for (const [apiName, base, expected] of cases) expect(name(apiName, base), apiName).toBe(expected)
  })

  it('同じ種族の各 apiName が異なる日本語表示名になる', () => {
    const groups = [
      ['ガブリアス', ['garchomp', 'garchomp-mega', 'garchomp-mega-z']],
      ['リザードン', ['charizard-mega-x', 'charizard-mega-y']],
      ['ロトム', ['rotom-heat', 'rotom-wash', 'rotom-frost', 'rotom-fan', 'rotom-mow']],
      ['イッカネズミ', ['maushold-family-of-three', 'maushold-family-of-four']],
      ['イルカマン', ['palafin-zero', 'palafin-hero']],
      ['ルガルガン', ['lycanroc-midday', 'lycanroc-midnight', 'lycanroc-dusk']],
      ['シャリタツ', ['tatsugiri-curly', 'tatsugiri-droopy', 'tatsugiri-stretchy', 'tatsugiri-mega']],
    ]
    for (const [base, apiNames] of groups) {
      const labels = apiNames.map((apiName) => name(apiName, base))
      expect(new Set(labels).size, base).toBe(apiNames.length)
    }
  })

  it('名冊已經帶型態時不重複加', () => {
    expect(name('garchomp-mega', 'メガガブリアス')).toBe('メガガブリアス')
    expect(name('raichu-alola', 'ライチュウ（アローラのすがた）')).toBe('ライチュウ（アローラのすがた）')
    expect(pokemonNameFor({ apiName: 'raichu-alola', chineseName: '雷丘 (阿羅拉的樣子)' }, 'zh-TW')).toBe('雷丘 (阿羅拉的樣子)')
  })

  it('中英文只補名冊裡重複的型態', () => {
    expect(pokemonNameFor({ apiName: 'maushold-family-of-four', displayName: 'Maushold' }, 'en')).toBe('Maushold (Family of Four)')
    expect(pokemonNameFor({ apiName: 'maushold-family-of-three', displayName: 'Maushold' }, 'en')).toBe('Maushold (Family of Three)')
    expect(pokemonNameFor({ apiName: 'maushold-family-of-four', chineseName: '一家鼠' }, 'zh-TW')).toBe('一家鼠（四隻家庭）')
    expect(pokemonNameFor({ apiName: 'maushold-family-of-three', chineseName: '一家鼠' }, 'zh-TW')).toBe('一家鼠（三隻家庭）')
    expect(pokemonNameFor({ apiName: 'squawkabilly-green-plumage', chineseName: '怒鸚哥' }, 'zh-TW')).toBe('怒鸚哥（綠羽毛）')
    expect(pokemonNameFor({ apiName: 'squawkabilly-yellow-plumage', chineseName: '怒鸚哥' }, 'zh-TW')).toBe('怒鸚哥（黃羽毛）')
    expect(pokemonNameFor({ apiName: 'squawkabilly-green-plumage', displayName: 'Squawkabilly' }, 'en')).toBe('Squawkabilly (Green Plumage)')
    expect(pokemonNameFor({ apiName: 'squawkabilly-yellow-plumage', displayName: 'Squawkabilly' }, 'en')).toBe('Squawkabilly (Yellow Plumage)')
    expect(pokemonNameFor({ apiName: 'garchomp-mega', displayName: 'Mega Garchomp' }, 'en')).toBe('Mega Garchomp')
  })
})

describe('排名與相關寶可夢', () => {
  const roster = [
    garchomp,
    mon('flygon', { speed: 100 }, { types: ['ground', 'dragon'] }),
    mon('fast', { speed: 130 }),
    mon('same-speed', { speed: 102 }),
    mon('slow', { speed: 30 }),
    mon('unsynced', { speed: 200 }, { statsSynced: false }),
  ]

  it('同分同名次，沒有能力值的不列入', () => {
    expect(speedRank(roster, garchomp)).toEqual({ value: 102, rank: 2, total: 5 })
    expect(speedRank(roster, roster[3])).toEqual({ value: 102, rank: 2, total: 5 })
    expect(totalRank(roster, garchomp)).toEqual({ value: 600, rank: 1, total: 5 })
    expect(speedRank(roster, roster[5])).toBeNull()
  })

  it('每個 apiName 只算一筆，優先用 -000 的型態', () => {
    const dup = [{ apiName: 'a', formId: '0001-001' }, { apiName: 'a', formId: '0001-000' }, { apiName: 'b', formId: 'x' }]
    expect(uniqueByApiName(dup).map((p) => p.formId)).toEqual(['0001-000', 'x'])
  })

  it('相同屬性組合不分順序，速度相近的不和它重複、不含自己與沒有能力值的', () => {
    const { sameType, nearSpeed } = relatedPokemon(roster, garchomp, 2)
    expect(sameType.map((p) => p.apiName)).toEqual(['flygon'])
    expect(nearSpeed.map((p) => p.apiName)).toEqual(['same-speed', 'fast'])
  })

  it('typeSlugs 接受 types 陣列或 typeSlots', () => {
    expect(typeSlugs({ typeSlots: [{ slot: 2, type: { name: 'ground' } }, { slot: 1, type: { name: 'dragon' } }] })).toEqual(['dragon', 'ground'])
  })
})

describe('詳情頁預渲染', () => {
  const roster = [garchomp, mon('flygon', {}, { japaneseName: 'フライゴン', types: ['dragon', 'ground'] })]
  const render = (data, locale = 'ja') => renderPokemonPage(template, data, locale, { t: t[locale] }, { roster })

  it('head 帶該語言的標題、canonical、hreflang 與麵包屑 JSON-LD', () => {
    const html = render(full)
    const seo = describePokemonPage({ ...full, locale: 'ja', t: t.ja })
    expect(seo.url).toBe(`${ORIGIN}/ja/pokemon/garchomp`)
    expect(html).toContain('<html lang="ja">')
    expect(html).toContain(`<title>${seo.title}</title>`)
    expect(html).toContain(`<link rel="canonical" href="${seo.url}" />`)
    expect(html.match(/rel="alternate" hreflang=/g)).toHaveLength(LOCALES.length + 1)
    expect(seo.jsonLd.map((b) => b['@type'])).toEqual(['BreadcrumbList'])
    expect(seo.jsonLd[0].itemListElement.map((i) => i.name)).toEqual(['ホーム', '図鑑', 'ガブリアス'])
  })

  it('內容包含種族值、排名、速度實數值、相性、特性、招式、工具與相關寶可夢', () => {
    const html = render(full)
    expect(html).toContain('<h1>ガブリアスの種族値・弱点・覚える技</h1>')
    expect(html).toContain('<td>108</td><td>130</td><td>95</td><td>80</td><td>85</td><td>102</td><td>600</td>')
    expect(html).toContain(fill(ja.seo.pokemon.rankSpeed, { value: 102, rank: 1, total: 2 }))
    expect(html).toContain('<td>122</td><td>154</td><td>169</td><td>308</td><td>338</td>')
    expect(html).toContain('<dt>4× 弱点</dt><dd>こおり</dd>')
    expect(html).toContain('<dt>さめはだ（隠れ特性）</dt>')
    expect(html).toContain('<td>じしん</td><td>じめん</td><td>物理</td><td>100</td><td>100</td>')
    expect(html).toContain('<td>まもる</td><td>ノーマル</td><td>変化</td><td>—</td><td>—</td>')
    expect(html).toContain('href="/ja/damage-calc?attacker=garchomp"')
    expect(html).toContain('<a href="/ja/pokemon/flygon">フライゴン</a>')
  })

  it('資料缺漏時不輸出對應區塊，也不留空表格', () => {
    const html = render({ pokemon: { ...garchomp, statsSynced: false }, matchup: null, moves: [], abilities: [] })
    for (const key of ['sectionStats', 'sectionSpeed', 'sectionMatchup', 'sectionAbilities', 'sectionMoves']) {
      expect(html, key).not.toContain(`<h2>${ja.seo.pokemon[key]}</h2>`)
    }
    expect(html).not.toContain('<table>')
    expect(html).toContain('<h1>ガブリアス</h1>')
    expect(html).toContain(`<h2>${ja.seo.pokemon.sectionTools}</h2>`)
  })
})

describe('批次端點回應', () => {
  const batch = {
    moves: {
      earthquake: { name: 'earthquake', japaneseName: 'じしん', type: 'ground', category: 'PHYSICAL', power: 100 },
      protect: { name: 'protect', japaneseName: 'まもる', type: 'normal', category: 'STATUS', power: null },
    },
    abilities: { 'rough-skin': { name: 'rough-skin', japaneseName: 'さめはだ' } },
    pokemon: {
      garchomp: {
        matchup: { types: ['dragon', 'ground'], quadWeaknesses: [{ type: 'ice', multiplier: 4 }] },
        moves: [
          { name: 'earthquake', source: 'MANUAL', verified: true },
          { name: 'protect', source: 'COMMUNITY', verified: false },
          { name: 'not-in-dictionary', source: 'MANUAL', verified: true },
        ],
        abilities: [{ name: 'rough-skin', slot: 3, hidden: true }],
      },
      pikachu: { matchup: null, moves: [], abilities: [] },
    },
  }

  it('展開後和逐隻端點的形狀相同', () => {
    const garchomp = expandPokemonDetailsBatch(batch).get('garchomp')
    expect(garchomp.matchup.quadWeaknesses[0].type).toBe('ice')
    expect(garchomp.moves).toEqual([
      { name: 'earthquake', japaneseName: 'じしん', type: 'ground', category: 'PHYSICAL', power: 100, source: 'MANUAL', verified: true },
      { name: 'protect', japaneseName: 'まもる', type: 'normal', category: 'STATUS', power: null, source: 'COMMUNITY', verified: false },
    ])
    expect(garchomp.abilities).toEqual([{ name: 'rough-skin', japaneseName: 'さめはだ', slot: 3, hidden: true }])
  })

  it('沒有資料的寶可夢得到空陣列與 null，不會沿用別隻的資料', () => {
    expect(expandPokemonDetailsBatch(batch).get('pikachu')).toEqual({ matchup: null, moves: [], abilities: [] })
  })

  it('回應形狀不對時丟出錯誤，讓建置退回逐隻請求', () => {
    expect(() => expandPokemonDetailsBatch(null)).toThrow()
    expect(() => expandPokemonDetailsBatch([])).toThrow()
    expect(() => expandPokemonDetailsBatch({ moves: {} })).toThrow()
  })
})
