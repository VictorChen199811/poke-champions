// npm run mobile:check -- [dist] [--base http://127.0.0.1:5381] [--wait]
// Match VITE_OFFLINE to the build. With --base, compare a combined Hosting
// preview (including PLAKORO) to the local artifact, without running page JS.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { SUPPORTED_LOCALES, manifestPath } from '../src/utils/appLaunch.js'

const { values: { base, wait }, positionals } = parseArgs({
  options: { base: { type: 'string' }, wait: { type: 'boolean' } }, allowPositionals: true,
})
assert.ok(!wait || base, '--wait requires --base')
const dist = resolve(positionals[0] || 'dist')
const mode = process.env.VITE_OFFLINE || 'off'
assert.ok(['on', 'off'].includes(mode), 'VITE_OFFLINE must be on or off')
const read = path => readFile(resolve(dist, '.' + path))
const script = '/poke-offline-sw.js'
// The preview URL may briefly return a 404 or the preceding release after
// the CLI reports success. Share a single wait budget across all routes.
const deadline = wait ? Date.now() + 60000 : 0
async function hosted(path, bytes) {
  for (;;) {
    const response = await fetch(new URL(path, base), { redirect: 'manual', signal: AbortSignal.timeout(15000) })
    const matches = response.status === 200 && bytes.equals(Buffer.from(await response.arrayBuffer()))
    if (matches) return response.headers
    if (response.status !== 200) await response.body?.cancel()
    if (![200, 404].includes(response.status) || Date.now() >= deadline) {
      assert.equal(response.status, 200, path)
      assert.fail('Hosting returned a different file for ' + path)
    }
    console.log('Waiting for Hosting', path, response.status)
    await delay(2000)
  }
}

async function artifact(path, file = path, type = 'text/html') {
  const bytes = await read(file)
  if (base) {
    const headers = await hosted(path, bytes)
    const mime = headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    const cache = headers.get('cache-control') || ''
    if (path === script) {
      // Firebase Hosting uses text/javascript, the emulator uses application/javascript.
      assert.match(mime || '', /^(text|application)\/javascript$/, path)
      assert.match(cache, /\bno-store\b/, path)
    } else assert.equal(mime, type, path)
    if (type !== 'image/png') assert.match(cache, /\bno-cache\b/, path)
    if (path.startsWith('/offline/')) assert.match(headers.get('x-robots-tag') || '', /\bnoindex\b/i, path)
  }
  return bytes
}

const root = await artifact('/', '/index.html')
const appleIcon = /rel="apple-touch-icon"[^>]*href="([^"]+)"/.exec(root.toString())?.[1]
assert.ok(appleIcon, 'Missing apple-touch-icon')
const icons = new Map([[appleIcon, '180x180']])
if (base) await artifact('/plakoro', '/plakoro/index.html')
for (const lang of ['', ...SUPPORTED_LOCALES]) {
  const path = manifestPath(lang)
  const app = JSON.parse(await artifact(path, path, 'application/manifest+json'))
  assert.equal(app.id, '/')
  assert.equal(app.scope, '/')
  assert.equal(app.display, 'standalone')
  assert.equal(app.start_url, lang ? '/?app_lang=' + lang : '/')
  if (lang) assert.equal(app.lang, lang)
  for (const size of ['192x192', '512x512']) {
    assert.ok(app.icons.some(icon => icon.sizes === size && (!icon.purpose || icon.purpose === 'any')), path)
  }
  assert.ok(app.icons.some(icon => icon.purpose === 'maskable' && icon.sizes === '512x512'), path)
  for (const icon of app.icons) {
    if (icons.has(icon.src)) assert.equal(icons.get(icon.src), icon.sizes, path)
    icons.set(icon.src, icon.sizes)
  }
  const home = lang ? await artifact(app.start_url, '/index.html') : root
  assert.ok(home.includes('rel="manifest" href="/manifest.json"'))
  if (!lang) continue
  const prefix = '/' + lang
  for (const [route, file] of [
    ['', ''], ['/team-builder', '/team-builder'], ['/types?view=chart', '/types'], ['/qa-route', '/_shell/app'],
    ['/teams/qa', '/_shell/team-detail'], ['/tournaments/qa', '/_shell/tournament-detail'],
  ]) {
    const html = await artifact(prefix + route, prefix + file + '.html')
    assert.ok(html.includes('rel="manifest" href="' + path + '"'), prefix + route)
    assert.ok(html.includes('href="' + appleIcon + '"'), prefix + route)
  }
  if (base) {
    await artifact('/plakoro' + prefix, '/plakoro' + prefix + '.html')
    await artifact('/plakoro' + prefix + '/rules', '/plakoro' + prefix + '/rules.html')
    await artifact('/plakoro' + prefix + '/pvp/qa', '/plakoro/index.html')
  }
}
for (const [path, size] of icons) {
  assert.match(path, /^\/[\w.-]+\.png(\?v=\d+)?$/)
  const png = await artifact(path, path.split('?')[0], 'image/png')
  assert.equal(png.toString('ascii', 1, 4), 'PNG', path)
  assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), size, path)
}

const worker = await artifact(script, script, 'application/javascript')
const marker = /^const RELEASE = (.+)/.exec(worker.toString())
assert.ok(marker, 'Missing offline release marker')
const release = JSON.parse(marker[1])
const files = await readdir(dist)
if (mode === 'off') {
  assert.equal(release, null, 'Expected cleanup worker')
  assert.ok(!files.includes('offline'), 'Unexpected offline data')
} else {
  assert.match(release?.version || '', /^[0-9a-f]{20}$/)
  assert.equal(release.path, '/offline/' + release.version + '/')
  assert.deepEqual(await readdir(resolve(dist, 'offline')), [release.version])
  const page = await artifact(release.path, release.path + 'index.html')
  assert.equal('sha256-' + createHash('sha256').update(page).digest('base64'), release.integrity)
  const labels = /<script id="messages" type="application\/json">(.+?)<\/script>/s.exec(page.toString())
  assert.ok(labels, 'Missing offline translations')
  const messages = JSON.parse(labels[1])
  for (const lang of SUPPORTED_LOCALES) {
    assert.ok(messages[lang].offlineApp.savedTypes)
    assert.ok(!messages[lang].offlineDamage, 'Damage trial must stay out of release builds')
  }
}
console.log('Mobile release OK', { mode, hosting: Boolean(base) })
