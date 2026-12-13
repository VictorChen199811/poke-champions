import { describe, expect, it } from 'vitest'
import { withShareSource, xIntentUrl, shareHashtags } from '../share'

describe('withShareSource', () => {
  it('adds the three source params for each method', () => {
    const x = new URL(withShareSource('https://example.com/ja/teams/abc', 'x', 'team'))
    expect(Object.fromEntries(x.searchParams)).toEqual({ utm_source: 'x', utm_medium: 'social', utm_campaign: 'share_team' })
    const copy = new URL(withShareSource('https://example.com/ja/teams/abc', 'copy_link', 'team'))
    expect(copy.searchParams.get('utm_source')).toBe('copy_link')
    expect(copy.searchParams.get('utm_medium')).toBe('share')
    const native = new URL(withShareSource('https://example.com/ja/teams/abc', 'native', 'speed_compare'))
    expect(native.searchParams.get('utm_source')).toBe('native_share')
    expect(native.searchParams.get('utm_campaign')).toBe('share_speed_compare')
  })

  it('keeps existing query params and the path', () => {
    const out = new URL(withShareSource('https://example.com/ja/damage-calc?calc=eyJhIjoxfQ', 'x', 'damage_calc'))
    expect(out.pathname).toBe('/ja/damage-calc')
    expect(out.searchParams.get('calc')).toBe('eyJhIjoxfQ')
    expect(out.searchParams.get('utm_campaign')).toBe('share_damage_calc')
  })

  it('replaces utm params that were already on the url', () => {
    const out = new URL(withShareSource('https://example.com/ja/pokemon?type=fire&utm_source=copy_link&utm_term=old', 'x', 'pokemon_search'))
    expect(out.searchParams.getAll('utm_source')).toEqual(['x'])
    expect(out.searchParams.has('utm_term')).toBe(false)
    expect(out.searchParams.get('type')).toBe('fire')
  })

  it('returns the url untouched for unknown methods, content types or bad urls', () => {
    expect(withShareSource('https://example.com/a', 'email', 'team')).toBe('https://example.com/a')
    expect(withShareSource('https://example.com/a', 'x', 'my secret team')).toBe('https://example.com/a')
    expect(withShareSource('not a url', 'x', 'team')).toBe('not a url')
    expect(withShareSource('', 'x', 'team')).toBe('')
  })
})

describe('xIntentUrl', () => {
  it('encodes text, url and hashtags', () => {
    const out = new URL(xIntentUrl({ text: '構築を共有 & テスト', url: 'https://example.com/ja/teams/abc?utm_source=x', hashtags: ['ポケモンチャンピオンズ', '#ポケチャン'] }))
    expect(out.origin + out.pathname).toBe('https://x.com/intent/post')
    expect(out.searchParams.get('text')).toBe('構築を共有 & テスト')
    expect(out.searchParams.get('url')).toBe('https://example.com/ja/teams/abc?utm_source=x')
    expect(out.searchParams.get('hashtags')).toBe('ポケモンチャンピオンズ,ポケチャン')
  })

  it('omits empty parts', () => {
    const out = new URL(xIntentUrl({ text: 'hi' }))
    expect([...out.searchParams.keys()]).toEqual(['text'])
    expect(new URL(xIntentUrl({ url: 'https://example.com', hashtags: ['', ' '] })).searchParams.has('hashtags')).toBe(false)
  })
})

describe('shareHashtags', () => {
  it('has tags for every site locale and falls back to English', () => {
    expect(shareHashtags('ja')).toContain('ポケモンチャンピオンズ')
    expect(shareHashtags('zh-TW').length).toBeGreaterThan(0)
    expect(shareHashtags('fr')).toEqual(shareHashtags('en'))
  })
})
