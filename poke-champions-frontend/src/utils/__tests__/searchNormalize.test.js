import { expect, it } from 'vitest'
import { includesNormalized, normalizeSearchKeyword, searchMatchRank } from '../searchNormalize'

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
