import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createAppInstall, installPlatform } from '../useAppInstall'

function setup(standalone = false) {
  const browser = new EventTarget()
  const display = Object.assign(new EventTarget(), { matches: false })
  browser.matchMedia = () => display
  browser.navigator = { standalone }
  const state = createAppInstall(browser)
  function offer(outcome = 'accepted') {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: vi.fn(),
      userChoice: Promise.resolve({ outcome }),
    })
    browser.dispatchEvent(event)
    return event
  }
  return { browser, display, state, offer }
}

describe('app installation', () => {
  it.each([
    ['Mozilla/5.0 (iPhone)', 0, 'ios'],
    ['Mozilla/5.0 (iPad)', 0, 'ios'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5, 'ios'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X)', 0, 'desktop'],
    ['Mozilla/5.0 (Linux; Android 13)', 2, 'android'],
    ['Windows', 0, 'desktop'],
  ])('selects instructions for %s with %i touch points', (userAgent, maxTouchPoints, expected) => {
    expect(installPlatform({ userAgent, maxTouchPoints })).toBe(expected)
  })

  it('waits for user interaction and consumes the event once even on a double click', async () => {
    const { state, offer } = setup()
    const event = offer()
    expect(event.defaultPrevented).toBe(true)
    expect(event.prompt).not.toHaveBeenCalled()
    await Promise.all([state.install(), state.install()])
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(state.installed.value).toBe(true)
    expect(state.standalone.value).toBe(false)
    expect(state.guideOpen.value).toBe(false)
  })

  it('allows retry after dismissal without automatically opening the guide', async () => {
    const { state, offer } = setup()
    offer('dismissed')
    await state.install()
    expect(state.installed.value).toBe(false)
    expect(state.guideOpen.value).toBe(false)
    await state.install()
    expect(state.guideOpen.value).toBe(true)
    const retry = offer()
    expect(state.canPrompt.value).toBe(true)
    await state.install()
    expect(retry.prompt).toHaveBeenCalledOnce()
    expect(state.guideOpen.value).toBe(false)
  })

  it('falls back to the guide when the system prompt fails', async () => {
    const { state, offer } = setup()
    offer().prompt.mockRejectedValue(new Error('unavailable'))
    await state.install()
    expect(state.guideOpen.value).toBe(true)
    expect(state.prompting.value).toBe(false)
  })

  it('hides the guide if installed via browser controls', async () => {
    const { state, browser } = setup()
    await state.install()
    browser.dispatchEvent(new Event('appinstalled'))
    expect(state.guideOpen.value).toBe(false)
    expect(state.installed.value).toBe(true)
  })

  it('suppresses prompts in standalone mode and removes listeners on disposal', async () => {
    const { state, offer } = setup(true)
    expect(state.standalone.value).toBe(true)
    expect(offer().defaultPrevented).toBe(false)
    await state.install()
    expect(state.guideOpen.value).toBe(false)
    const desktop = setup()
    desktop.display.dispatchEvent(Object.assign(new Event('change'), { matches: true }))
    expect(desktop.state.installed.value).toBe(true)
    expect(desktop.state.standalone.value).toBe(true)
    desktop.display.dispatchEvent(Object.assign(new Event('change'), { matches: false }))
    expect(desktop.state.standalone.value).toBe(false)
    desktop.state.dispose()
    expect(desktop.offer().defaultPrevented).toBe(false)
  })

  it('ships the actual icon sizes required by the manifest', () => {
    const root = new URL('../../../public/', import.meta.url)
    const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'))
    const standard = manifest.icons.filter(icon => !icon.purpose || icon.purpose === 'any')
    expect(standard.map(icon => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    expect(manifest.icons.some(icon => icon.purpose === 'maskable')).toBe(true)
    for (const icon of [...manifest.icons, { src: '/apple-touch-icon.png', sizes: '180x180' }]) {
      const png = readFileSync(new URL(icon.src.slice(1), root))
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(icon.sizes.split('x').map(Number))
    }
  })
})
