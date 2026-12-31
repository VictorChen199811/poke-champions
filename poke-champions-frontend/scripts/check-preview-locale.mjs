// Optional Playwright check for the combined site. No account, analytics or backend required.
// node scripts/check-preview-locale.mjs https://<preview>.web.app [--offline]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright')
const { origin } = new URL(process.argv[2])
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined })
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  await context.addInitScript(() => localStorage.setItem('poke-consent', 'denied'))
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort()
  })
  const page = await context.newPage()
  const preference = () => page.evaluate(() => localStorage.getItem('poke-lang'))
  await page.goto(origin + '/en')
  await page.locator('#tabbar-tab-more').tap()
  await page.locator('#tabbar-sheet select').selectOption('zh-TW')
  await page.waitForURL(origin + '/zh-TW')
  assert.equal(await preference(), 'zh-TW')

  // Hold the first lazy route so a fast tap cannot switch to the home page.
  let release
  const ready = new Promise(resolve => { release = resolve })
  await page.route('**/plakoro/assets/RulesPage-*.js', async route => {
    await ready
    await route.continue()
  })
  const select = page.locator('.top__lang select')
  try {
    await page.goto(origin + '/plakoro/ja/rules?source=qa#rules', { waitUntil: 'domcontentloaded' })
    await select.waitFor()
    assert.ok(await select.isDisabled(), 'Language selector became active before the route resolved')
  } finally {
    release()
  }
  await page.waitForSelector('.top__lang select:enabled')
  assert.equal(await select.inputValue(), 'ja')
  assert.equal(await preference(), 'zh-TW', 'A shared link overwrote the main app language')
  await select.selectOption('en')
  await page.waitForURL(origin + '/plakoro/en/rules?source=qa#rules')
  await page.waitForFunction(() => localStorage.getItem('poke-lang') === 'en')
  await page.goto(origin + '/?app_lang=ja')
  await page.waitForURL(origin + '/en')
  if (process.argv.includes('--offline')) {
    await page.waitForFunction(async () => {
      const registration = await navigator.serviceWorker.getRegistration('/')
      return registration?.active?.state === 'activated'
    }, undefined, { timeout: 30000 })
    await context.setOffline(true)
    const reopened = await context.newPage()
    await reopened.goto(origin + '/?app_lang=ja')
    await reopened.waitForSelector('#offline .retry')
    assert.equal(await reopened.locator('html').getAttribute('lang'), 'en')
  }
  console.log('PLAKORO deep links, manual language preference and launch OK')
} finally {
  await browser.close()
}
