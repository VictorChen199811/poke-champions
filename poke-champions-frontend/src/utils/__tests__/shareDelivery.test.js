import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadImageBlob, imageShareData, saveImageBlob } from '../shareCardImage'
import { teamCardDefaults, nativeShare, withShareSource, SHARE_METHODS } from '../share'
import { sanitizeParams, sharePagePath, trackEvent } from '../analytics'
import { copyText } from '../clipboard'

const png = new Blob(['png'], { type: 'image/png' })
const name = 'test.png'
const url = 'https://example.test/ja/teams/Test1234'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function device() {
  const share = vi.fn().mockResolvedValue(undefined)
  const canShare = vi.fn().mockImplementation(data => !data.url)
  vi.stubGlobal('navigator', { share, canShare })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
  return { share, canShare }
}

describe('sharing a PNG', () => {
  it.each([{}, { isPublic: false, expired: false }, { isPublic: true, expired: true }, { isPublic: true }])(
    'does not prefill names, IDs or card links when public status is uncertain or inactive %j', flags => {
      const team = { title: 'secret', rentalCode: 'private', ...flags }
      expect(teamCardDefaults(team, url)).toEqual({ initialTitle: '', initialTeamId: '', shareUrl: '' })
    })

  it('allows the public card to offer a link without attaching it automatically', () => {
    expect(teamCardDefaults({ title: 'Example', rentalCode: 'ABC', isPublic: true, expired: false }, url))
      .toEqual({ initialTitle: 'Example', initialTeamId: 'ABC', shareUrl: url })
  })

  it('probes the exact combination and does not add text or an implicit URL', async () => {
    const { share, canShare } = device()
    const fileOnly = imageShareData(png, name)
    expect(Object.keys(fileOnly)).toEqual(['files'])
    expect(fileOnly.files[0]).toMatchObject({ name, type: 'image/png', size: png.size })
    expect(imageShareData(png, name, url)).toBeNull()
    canShare.mockReturnValue(true)
    const data = imageShareData(png, name, url)
    expect(data.url).toBe(url)
    expect(await nativeShare(data)).toBe('shared')
    expect(share).toHaveBeenCalledWith(canShare.mock.calls.at(-1)[0])
  })

  it('handles absent, partial or throwing share APIs', async () => {
    vi.stubGlobal('navigator', {})
    expect(imageShareData(png, name)).toBeNull()
    expect(await nativeShare({ url })).toBe('unsupported')
    const { canShare, share } = device()
    canShare.mockImplementation(() => { throw new Error('denied') })
    expect(imageShareData(png, name)).toBeNull()
    expect(await nativeShare(null)).toBe('unsupported')
    expect(share).not.toHaveBeenCalled()
  })

  it('keeps cancellation separate from failure and does not start a download on cancellation', async () => {
    const { share } = device()
    share.mockRejectedValueOnce({ name: 'AbortError' }).mockRejectedValueOnce({ name: 'NotAllowedError' })
    expect(await saveImageBlob(png, name)).toBe('cancelled')
    expect(await nativeShare({ url })).toBe('unsupported')
  })

  it.each([true, false])('cleans up the download even if click fails (%s)', fails => {
    const { share } = device()
    vi.useFakeTimers()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const link = { click: vi.fn(), remove: vi.fn() }
    if (fails) link.click.mockImplementation(() => { throw new Error('blocked') })
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } })
    if (fails) expect(() => downloadImageBlob(png, name)).toThrow('blocked')
    else expect(downloadImageBlob(png, name)).toBe('downloaded')
    expect(link).toMatchObject({ href: 'blob:preview', download: name })
    expect(link.remove).toHaveBeenCalledOnce()
    expect(share).not.toHaveBeenCalled()
    expect(revoke).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:preview')
  })

  it('removes temporary clipboard content when copying is blocked', async () => {
    device()
    const ta = { style: {}, setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn() }
    vi.stubGlobal('document', { createElement: () => ta, body: { appendChild: vi.fn() },
      execCommand: () => { throw new Error('blocked') } })
    expect(await copyText(url)).toBe(false)
    expect(ta.remove).toHaveBeenCalledOnce()
  })
})

describe('share attribution', () => {
  it.each([
    ['teams/Test1234', 'team'], ['damage-calc', 'damage_calc'],
    ['speed-compare', 'speed_compare'], ['pokemon', 'pokemon_search'],
  ])('only forwards recognized campaigns for %s', (page, type) => {
    for (const method of SHARE_METHODS) {
      const input = 'https://example.test/en/' + page + '?q=secret&utm_term=hidden#replay=private'
      const link = new URL(withShareSource(input, method, type))
      expect(link.hash).toBe('')
      expect(link.searchParams.has('utm_term')).toBe(false)
      expect(link.searchParams.has('q')).toBe(type !== 'team')
      const query = Object.fromEntries(link.searchParams)
      const safe = '/en/' + page.split('/')[0]
      expect(sharePagePath(link.pathname, query)).toBe(safe + link.search.replace('q=secret&', ''))
      for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
        expect(sharePagePath(link.pathname, { ...query, [key]: 'unknown' })).toBe(safe)
      }
    }
  })

  it('filters enum-like private data and accepts only card-specific delivery codes', () => {
    expect(sanitizeParams('content_share', { method: 'ABC123', content_type: 'TeamName' })).toEqual({})
    expect(sanitizeParams('team_share', { method: 'ABC123', member_count: 123, delivery: 'download' })).toEqual({})
    expect(sanitizeParams('team_share', { method: 'copy_link', delivery: 'native_link' })).toEqual({ method: 'copy_link' })
    for (const delivery of ['download', 'native_file', 'native_link']) {
      const card = { method: 'share_card', member_count: 6, delivery }
      expect(sanitizeParams('team_share', card)).toEqual(card)
    }
  })

  it('sends only consented events with a redacted title, referrer and location', () => {
    const gtag = vi.fn()
    const location = { origin: 'https://example.test', pathname: '/ja/teams/Test1234', search: '?q=private' }
    vi.stubGlobal('window', { gtag, location })
    const card = { method: 'share_card', delivery: 'download', member_count: 6 }
    localStorage.setItem('poke-consent', 'denied')
    trackEvent('team_share', card)
    localStorage.setItem('poke-consent', 'granted')
    trackEvent('team_share', { method: 'SECRETCODE' })
    trackEvent('content_share', { method: 'x', content_type: 'team' })
    trackEvent('team_share', card)
    location.pathname = '/ja/speed-compare'
    trackEvent('content_share', { method: 'x', content_type: 'speed_compare' })
    trackEvent('speed_compare', { ally_count: 2 })
    expect(gtag).toHaveBeenCalledTimes(3)
    expect(gtag.mock.calls[2][2]).toMatchObject({ page_referrer: '', page_location: 'https://example.test/ja/speed-compare' })
    expect(gtag.mock.calls[0][2]).toEqual({ ...card, site_locale: 'ja', page_title: 'Team', page_referrer: '',
      page_location: 'https://example.test/ja/teams' })
    expect(gtag.mock.calls[1][2]).toMatchObject({ page_title: 'speed_compare', page_referrer: '',
      page_location: 'https://example.test/ja/speed-compare' })
  })
})
