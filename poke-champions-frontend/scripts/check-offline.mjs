// Local production preview, never a deployment. Requires optional Playwright.
// VITE_OFFLINE=on npm run build && node scripts/check-offline.mjs [dist]
// Add VITE_OFFLINE_DAMAGE=preview to the build and --damage after [dist] to exercise M1-6.
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { preview } from 'vite'
import { offlineFiles } from './offlineBuild.mjs'
import { calculateTrial, trials } from '../src/offline/damage/trial.js'
import sample from '../src/offline/damage/sample.json' with { type: 'json' }
import { dataVersion, messages } from './typeData.mjs'
import { ALL_TYPES, getAttackEffectiveness } from '../src/utils/teamStats.js'

const { chromium } = createRequire(import.meta.url)('playwright')
async function until(check) {
  const deadline = Date.now() + 10000
  while (!await check()) {
    if (Date.now() > deadline) throw new Error('Worker lifecycle did not settle')
    await delay(50)
  }
}
const outDir = resolve(process.argv[2] || 'dist')
const script = 'poke-offline-sw.js'
const initial = await readFile(resolve(outDir, script), 'utf8')
assert.match(initial, /^const RELEASE = \{/, 'Build with VITE_OFFLINE=on first')
const release = JSON.parse(initial.split('\n')[0].slice('const RELEASE = '.length))
const html = await readFile(resolve(outDir, release.path.slice(1), 'index.html'), 'utf8')
const damage = process.argv.includes('--damage')
assert.equal(html.includes('shuca-berry'), damage, 'Use --damage only for VITE_OFFLINE_DAMAGE=preview')
const next = offlineFiles(html.replace('<body>', '<body data-release="next">'), 'preview-next')
const cleanup = offlineFiles(null, 'off')
const entry = Object.keys(next).find(key => key.startsWith('offline/'))
let stage = 'initial'
const server = await preview({
  configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'offline-rehearsal',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, proceed) => {
        if (req.url === '/en/types?view=attack') {
          res.writeHead(503).end('Service unavailable')
        } else if (req.url === '/en/speed-tiers') {
          // Slower than the six-second navigation budget.
          const timer = setTimeout(() => res.end('late response'), 8000)
          res.on('close', () => clearTimeout(timer))
        } else if (stage !== 'initial' && req.url === '/' + script) {
          res.setHeader('Content-Type', 'application/javascript')
          res.end((stage === 'off' ? cleanup : next)[script])
        } else if (req.url + 'index.html' === '/' + entry) {
          res.setHeader('Content-Type', 'text/html')
          if (stage === 'interrupted') return res.destroy()
          res.end(stage === 'rewrite' ? '<html>Wrong page</html>' : next[entry])
        } else proceed()
      })
    },
  }],
})
const base = server.resolvedUrls.local[0]
async function checkTypes(tab, lang, shots = false) {
  const labels = ALL_TYPES.map(name => messages[lang].pokemon.types[name])
  await tab.waitForSelector('.type-btn')
  assert.deepEqual(await tab.locator('.type-btn-name').allTextContents(), labels)
  assert((await tab.locator('.data-version').innerText()).includes(dataVersion))
  const select = type => tab.locator('.type-btn.' + type).click()
  const group = cls => tab.locator(`.matchup-group:has(.matchup-title.${cls}) .type-badge`)
  const fit = async () => assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const capture = async name => {
    if (shots && process.env.OFFLINE_SHOTS) {
      await tab.screenshot({ path: resolve(process.env.OFFLINE_SHOTS, name + '.png'), animations: 'disabled' })
    }
  }
  await select('fire')
  assert.equal(await group('warn').count(), 3)
  await select('flying')
  assert.deepEqual(await group('danger').allTextContents(), [messages[lang].pokemon.types.rock])
  assert.deepEqual(await group('immune').allTextContents(), [messages[lang].pokemon.types.ground])
  await fit()
  await capture(lang)
  const defense = await tab.locator('.matchup-sections').innerText()
  const modes = tab.locator('.mode-tabs .segment')
  await modes.nth(1).click()
  await tab.locator('.type-btn.ground[aria-pressed=false]').waitFor()
  await select('ground')
  assert.equal(await group('immune').count(), 1)
  await select('ice')
  assert.equal(await group('immune').count(), 0)
  assert((await group('good').allTextContents()).includes(messages[lang].pokemon.types.flying))
  await select('fighting')
  await select('electric')
  assert.equal(await tab.locator('.selected-types .type-badge').count(), 4)
  const attack = await tab.locator('.matchup-sections').innerText()
  await fit()
  await tab.locator('.btn-clear').click()
  assert.equal(await tab.locator('.matchup-result').count(), 0)
  await modes.nth(2).click()
  await tab.waitForSelector('.type-chart')
  assert.deepEqual(await tab.locator('.chart-col-badge').allTextContents(), labels)
  assert.deepEqual(await tab.locator('.chart-row .type-badge').allTextContents(), labels)
  const cells = await tab.locator('.chart-cell .sr-only').allTextContents()
  assert.deepEqual(cells, ALL_TYPES.flatMap(a => ALL_TYPES.map(d => getAttackEffectiveness(a, d) + '×')))
  await fit()
  assert(await tab.locator('.chart-scroll').evaluate(node => {
    node.scrollLeft = node.scrollWidth
    const last = node.querySelector('.chart-col:last-child')
    const corner = node.querySelector('.chart-corner')
    const visible = node.getBoundingClientRect()
    return node.scrollLeft > 0 && last.getBoundingClientRect().right <= visible.right + 1 &&
      corner.getBoundingClientRect().left >= visible.left
  }))
  await tab.locator('.chart-scroll').evaluate(node => { node.scrollLeft = 0 })
  await capture(lang + '-chart')
  return { defense, attack, cells }
}

async function checkDamage(tab, lang) {
  const toggle = tab.locator('.swap')
  const panel = tab.locator('.damage-trial')
  await toggle.click()
  await panel.waitFor()
  const revision = createHash('sha256').update(JSON.stringify(sample)).digest('hex').slice(0, 8)
  assert((await panel.locator('.revision').innerText()).includes(revision))
  const rolls = () => panel.locator('.rolls li').allTextContents()
  for (let i = 0; i < trials.length; i++) {
    await panel.locator('select').selectOption({ index: i })
    assert.deepEqual(await rolls(), calculateTrial(sample, i).result.rolls.map(String))
    assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (!i && process.env.OFFLINE_SHOTS) {
      await tab.screenshot({ path: resolve(process.env.OFFLINE_SHOTS, 'damage-' + lang + '.png') })
    }
  }
  await panel.locator('select').selectOption({ index: 2 })
  for (const key of ['critical', 'items', 'doubles']) await panel.locator('input[name=' + key + ']').click()
  await toggle.click()
  assert(await tab.locator('.type-chart').isVisible())
  await toggle.click()
  const expected = calculateTrial(sample, 2, { critical: true, items: false, doubles: false })
  assert.deepEqual(await rolls(), expected.result.rolls.map(String))
}

let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  context.setDefaultTimeout(10000)
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort())
  let page = await context.newPage()
  await page.goto(base + 'ja')
  await until(() => page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistration('/'))?.active?.state === 'activated'))
  await page.reload()
  await page.waitForSelector('main[data-route=home]')
  const snapshot = p => p.evaluate(async () => {
    const keys = (await caches.keys()).filter(key => key.startsWith('poke-champions-offline-'))
    return Promise.all(keys.map(async key => (await (await caches.open(key)).keys()).map(r => new URL(r.url).pathname)))
  })
  const first = await snapshot(page)
  assert.equal(first.length, 1)
  assert.equal(first[0].length, 1)
  assert.match(first[0][0], /^\/offline\/[a-f0-9]{20}\/$/)
  // A lost language chunk must not change the chosen language or app launch URL.
  await page.route(/\/assets\/en-[^/]+\.js$/, route => route.abort())
  await page.locator('#tabbar-tab-more').click()
  const language = page.locator('#tabbar-sheet select')
  await language.selectOption('en')
  await page.waitForSelector('#tabbar-sheet .language-error')
  assert.equal(await language.inputValue(), 'ja')
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja')
  assert.equal(await page.locator('link[rel=manifest]').getAttribute('href'), '/manifest-ja.json')
  assert.equal(await page.evaluate(() => localStorage.getItem('poke-lang')), null)
  assert.equal(page.url(), base + 'ja')
  await page.goto(base + 'en/types?view=attack')
  await page.waitForSelector('.retry')
  assert.equal(await page.locator('.mode-tabs .segment').nth(1).getAttribute('aria-pressed'), 'true')
  await page.evaluate(async () => {
    localStorage.setItem('poke-lang', 'en')
    await caches.open('other-app')
  })
  await page.close()
  await context.setOffline(true)
  const tab = await context.newPage()
  const errors = []
  tab.on('pageerror', error => errors.push(error.message))
  const requests = []
  tab.on('request', request => {
    if (!request.isNavigationRequest()) requests.push(request.url())
  })
  const results = {}
  for (const [path, lang, width] of [['?app_lang=ja', 'en', 320], ['ja/types', 'ja', 360], ['zh-TW', 'zh-TW', 390]]) {
    await tab.setViewportSize({ width, height: 844 })
    const result = await tab.goto(base + path)
    assert(result.fromServiceWorker())
    assert.equal(await tab.locator('html').getAttribute('lang'), lang)
    assert.equal(await tab.locator('header span').innerText(), messages[lang].offlineApp.savedTypes)
    results[lang] = await checkTypes(tab, lang, true)
    if (damage) await checkDamage(tab, lang)
    else assert.equal(await tab.locator('.swap').count(), 0)
  }
  await tab.evaluate(() => localStorage.removeItem('poke-lang'))
  await tab.goto(base + '?app_lang=ja')
  assert.equal(await tab.locator('html').getAttribute('lang'), 'ja')
  await tab.goto(base + 'en/types?view=chart')
  assert.equal(await tab.locator('.chart-cell').count(), 324)
  await tab.locator('.mode-tabs .segment').nth(1).click()
  assert.equal(tab.url(), base + 'en/types?view=attack')
  await tab.reload()
  assert.equal(await tab.locator('.mode-tabs .segment').nth(1).getAttribute('aria-pressed'), 'true')
  await tab.locator('.mode-tabs .segment').first().click()
  assert.equal(tab.url(), base + 'en/types')
  const timings = []
  for (let i = 0; i < 7; i++) {
    const response = await tab.goto(base + 'zh-TW/damage-calc')
    assert(response.fromServiceWorker())
    assert(await tab.locator(damage ? '.damage-trial' : '.type-grid').isVisible())
    timings.push(await tab.evaluate(() => performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd))
  }
  assert(timings.every(t => t > 0))
  console.log('Offline /damage-calc median DOMContentLoaded (7 warm navigations)', timings.sort((a, b) => a - b)[3].toFixed(1), 'ms')
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  for (const path of ['ja/damage-calc?calc=private', 'en/types?view=chart&share=x', 'plakoro', 'plakoro/ja', 'admin/login', 'en/battle-log', 'ja/my-teams', 'ja/teams/code', 'ja?share=x']) {
    const blocked = await context.newPage()
    await assert.rejects(blocked.goto(base + path), /net::ERR_/)
    await blocked.close()
  }
  await tab.goto(base + 'ja/types')
  await tab.locator('.type-btn.fire').click()
  await context.setOffline(false)
  await tab.locator('p[role=status]:not(:empty)').waitFor()
  assert.equal(await tab.locator('.type-btn.fire').getAttribute('aria-pressed'), 'true')
  await tab.locator('.retry').click()
  await tab.waitForSelector('main[data-route=types]')
  for (const lang of ['ja', 'zh-TW', 'en']) {
    if (lang !== 'ja') await tab.goto(base + lang + '/types')
    assert.deepEqual(await checkTypes(tab, lang), results[lang])
  }
  assert(!requests.some(url => url.includes('/api/roster/types')))
  console.log('Three locales, single/dual defense, attack coverage and 324 chart cells match online and offline')
  await tab.goto(base + 'en/speed-tiers')
  assert.equal(await tab.locator('.retry').innerText(), 'Try again')
  assert.equal(await tab.locator('p[role=status]').innerText(), messages.en.offlineApp.otherTools)
  await tab.close()
  page = await context.newPage()
  await page.goto(base + 'ja')
  await page.waitForSelector('main[data-route=home]')
  await page.evaluate(async () => {
    for (const name of await caches.keys()) if (name.startsWith('poke-champions-offline-')) await caches.delete(name)
  })
  await page.reload()
  await until(async () => (await snapshot(page))[0]?.length === 1)
  assert.deepEqual(await snapshot(page), first)
  console.log('Offline launch, language, private route exclusions, retry, slow network and repair passed')

  await page.goto(base + 'ja/team-builder')
  await page.waitForSelector('main[data-route=team-builder]')
  const draft = JSON.stringify(Array.from({ length: 6 }, (_, i) =>
    ({ pokemon: i ? null : { apiName: 'whimsicott' }, moves: [] })))
  await page.evaluate(value => localStorage.setItem('poke-champions-team', value), draft)
  await page.locator('.page-header-actions button').filter({ hasText: 'upload' }).first().click()
  const editor = page.locator('.import-textarea')
  await page.waitForFunction(() => document.activeElement?.matches('.import-textarea'))
  await editor.fill('Whimsicott')
  async function update() {
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/')).update().then(() => true))
    await until(() => page.evaluate(async () => !(await navigator.serviceWorker.getRegistration('/')).installing))
    return page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration('/')).waiting))
  }
  for (stage of ['interrupted', 'rewrite']) {
    assert.equal(await update(), false)
    assert.deepEqual(await snapshot(page), first)
    assert.equal(await page.locator('.offline-notice').count(), 0)
    await context.setOffline(true)
    const old = await context.newPage()
    await old.goto(base + 'en/types?view=chart')
    assert.equal(await old.locator('.chart-cell').count(), 324)
    assert.equal(await old.locator('body').getAttribute('data-release'), null)
    await old.close()
    await context.setOffline(false)
  }
  stage = 'next'
  assert(await update())
  await page.waitForSelector('.offline-notice')
  assert.equal(await editor.inputValue(), 'Whimsicott')
  assert.equal((await snapshot(page)).length, 2)
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto(base + 'en/about')
  await reopened.waitForSelector('main[data-route=about]')
  await until(() => reopened.evaluate(async () => (await caches.keys()).length === 2))
  assert.deepEqual(await snapshot(reopened), [['/' + entry.replace('index.html', '')]])
  console.log('Interrupted download, wrong HTML, waiting update and activation passed')
  await context.setOffline(true)
  await reopened.goto(base + 'ja/types?view=attack')
  await reopened.waitForSelector('body[data-release=next] .type-btn')
  assert.equal(await reopened.locator('.mode-tabs .segment').nth(1).getAttribute('aria-pressed'), 'true')
  await context.setOffline(false)
  stage = 'off'
  await reopened.evaluate(async () => (await navigator.serviceWorker.getRegistration('/')).update().then(() => true))
  await until(() => reopened.evaluate(async () => !(await navigator.serviceWorker.getRegistration('/')) &&
    (await caches.keys()).length === 1))
  assert.deepEqual(await reopened.evaluate(() => caches.keys()), ['other-app'])
  assert.equal(await reopened.evaluate(() => localStorage.getItem('poke-champions-team')), draft)
  console.log('Cleanup preserved unrelated cache and local storage')
} finally {
  await browser?.close()
  await server.close()
}
