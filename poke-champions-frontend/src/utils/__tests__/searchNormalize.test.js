import { expect, it } from 'vitest'
import { createPokemonSearch, includesNormalized, normalizeSearchKeyword, searchMatchRank } from '../searchNormalize'

it.each(['ぴかちゅう', 'ピカチュウ', 'ﾋﾟｶﾁｭｳ', 'ぴかチュウ', 'ひ\u309aかちゅう'])('matches %s against a Japanese name', input => {
  expect(includesNormalized('ピカチュウ', normalizeSearchKeyword(input))).toBe(true)
})

it('keeps long vowels, small kana and voicing distinct', () => {
  expect(normalizeSearchKeyword(' げんがー ')).toBe('ゲンガー')
  expect(normalizeSearchKeyword('ぴかちゆう')).not.toBe('ピカチュウ')
  expect(normalizeSearchKeyword('か')).not.toBe('ガ')
})

it('preserves Chinese names and normalizes Latin text and dex numbers', () => {
  expect(normalizeSearchKeyword(' 皮卡丘　ＰＩＫＡ ＃０２５ ')).toBe('皮卡丘 pika #025')
})

it('matches spaced hiragana and mixed-language words across Pokémon names', () => {
  const names = ['Mega Charizard X', 'メガリザードンX']
  expect(searchMatchRank(names, 'めが りざーどん')).toBe(0)
  expect(searchMatchRank(names, 'mega りざーどん')).toBe(0)
  expect(searchMatchRank(names, 'りざーどん mega')).toBe(1)
  expect(searchMatchRank(names, 'mega ぴかちゅう')).toBe(-1)
})

const roster = [
  { apiName: 'charizard-mega-x', displayName: 'Mega Charizard X', japaneseName: 'メガリザードンX' },
  { apiName: 'charizard-mega-y', displayName: 'Mega Charizard Y', japaneseName: 'メガリザードンY' },
  { apiName: 'charizard', displayName: 'Charizard', chineseName: '噴火龍', japaneseName: 'リザードン' },
]

it.each(['めが ﾘｻﾞｰﾄﾞﾝ', 'Ｍｅｇａ char', '噴火龍', 'りざーどん', '  ', 'メガ z'])(
  'indexed global search preserves the order and matches for %s', query => {
    const expected = roster.map(p => ({
      p, rank: searchMatchRank([p.chineseName, p.displayName, p.japaneseName, p.apiName], query),
    })).filter(row => row.rank >= 0).sort((a, b) => a.rank - b.rank).map(row => row.p)
    expect(createPokemonSearch(roster)(query)).toEqual(expected)
  })

it('allows a late prefix hit to displace substring hits at the limit', () => {
  const search = createPokemonSearch(roster)
  expect(search('りざー', 1)).toEqual([roster[2]])
  expect(search('りざー', 2)).toEqual([roster[2], roster[0]])
  expect(search('mega', 1)).toEqual([roster[0]])
})

it('reads each name once for repeated queries and replaces the index with the roster', () => {
  let reads = 0
  const search = createPokemonSearch([{ get displayName() { reads++; return 'Charizard' } }])
  for (const query of ['c','ch','cha']) expect(search(query)).toHaveLength(1)
  expect(reads).toBe(1)
  expect(createPokemonSearch([])('cha')).toEqual([])
})
