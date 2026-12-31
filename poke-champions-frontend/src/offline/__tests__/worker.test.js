import { runInNewContext } from 'node:vm'
import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { buildOfflinePage, offlineFiles } from '../../../scripts/offlineBuild.mjs'
import { connectOffline } from '../registration'

const origin = 'https://test.example'
const script = '/poke-offline-sw.js'
const files = offlineFiles(await buildOfflinePage(), 'build-a')
const entry = Object.keys(files).find(path => path.endsWith('/index.html'))
const path = '/' + entry.replace('index.html', '')
const cacheName = 'poke-champions-offline-v1-' + path.split('/')[2]
const page = () => new Response(files[entry], { headers: { 'Content-Type': 'text/html' } })

function worker(source = files[script.slice(1)]) {
  const handlers = {}
  const put = vi.fn()
  const caches = {
    open: vi.fn(async () => ({ put })), match: vi.fn().mockResolvedValue(undefined),
    keys: vi.fn(async () => []), delete: vi.fn(),
  }
  const self = {
    location: { origin }, registration: { unregister: vi.fn() }, skipWaiting: vi.fn(),
    addEventListener: (key, callback) => { handlers[key] = callback },
  }
  const fetch = vi.fn(async () => page())
  runInNewContext(source, { self, caches, fetch, URL, Response, setTimeout, clearTimeout })
  function fire(type, event = {}) {
    let result
    const capture = promise => { result = promise }
    handlers[type]?.({ ...event, waitUntil: capture, respondWith: capture })
    return result
  }
  const navigate = (url, props) => fire('fetch', {
    request: { url: new URL(url, origin).href, method: 'GET', mode: 'navigate', ...props },
  })
  return { fire, navigate, self, fetch, caches, put }
}

it('pins one complete localized page without a third-party or application dependency', async () => {
  const { fire, fetch, caches, put, self } = worker()
  await fire('install')
  expect(self.skipWaiting).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledExactlyOnceWith(path, expect.objectContaining({
    integrity: 'sha256-' + createHash('sha256').update(files[entry]).digest('base64'),
    credentials: 'omit', cache: 'no-store', redirect: 'error',
  }))
  expect(caches.open).toHaveBeenCalledExactlyOnceWith(cacheName)
  expect(put).toHaveBeenCalledExactlyOnceWith(path, expect.any(Response))
  const html = await put.mock.calls[0][1].text()
  expect(html).not.toMatch(/__ICON__|__MESSAGES__|__STYLE__|__JS__|<script [^>]*src=|<link [^>]*href="(?!data:)|gtag\(|\/api\/roster/)
  for (const lang of ['ja', 'en', 'zh-TW']) expect(html).toContain('"' + lang + '":')
})

it.each(['/plakoro', '/plakoro/ja', '/admin', '/admin/login', '/__/auth/handler',
  '/ja/my-teams', '/ja/battle-log', '/ja/teams', '/ja/teams/code', '/api/roster/pokemon',
  '/en/team-builder?add=x', '/en/types?view=chart&share=x', '/ja/types?view=other', '/en/pokemon?view=chart', '/ja/battle-advisor#replay=x',
  '/?app_lang=ja&share=x', '/?app_lang=xx', '/zh-TW?utm_source=test',
  '/assets/index.js', 'https://other.example/ja', '/ads.txt',
])('does not intercept or store %s', url => {
  const { navigate, fetch, caches } = worker()
  expect(navigate(url)).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
  expect(caches.open).not.toHaveBeenCalled()
})

it('ignores writes and subresources, and passes online responses through unchanged', async () => {
  const { navigate, fetch, put, caches } = worker()
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
    expect(navigate('/ja', { method })).toBeUndefined()
  }
  expect(navigate('/ja', { mode: 'cors' })).toBeUndefined()
  const original = new Response('prerendered HTML')
  fetch.mockResolvedValueOnce(original)
  expect(await navigate('/ja')).toBe(original)
  expect(caches.match).not.toHaveBeenCalled()
  expect(put).not.toHaveBeenCalled()
})

it.each(['/', '/?app_lang=en', '/?app_lang=zh-TW', '/ja/', '/en/types', '/ja/types?view=chart', '/en/types/?view=attack', '/ja/battle-advisor'])(
  'falls back only to the active entry for %s', async url => {
    const { navigate, fetch, caches } = worker()
    fetch.mockRejectedValue(new Error('offline'))
    const fallback = page()
    caches.match.mockResolvedValue(fallback)
    expect(await navigate(url)).toBe(fallback)
    expect(caches.match).toHaveBeenCalledWith(path, { cacheName })
  },
)

it.each([502, 503, 504])('serves a prepared copy for transient HTTP %i but preserves errors if evicted', async status => {
  const { navigate, fetch, caches } = worker()
  const down = new Response('unavailable', { status })
  fetch.mockResolvedValue(down)
  const fallback = page()
  caches.match.mockResolvedValueOnce(fallback)
  expect(await navigate('/ja/types')).toBe(fallback)
  expect(await navigate('/ja/types')).toBe(down)
})

it.each([401, 403, 404])('does not hide HTTP %i with a cached page', async status => {
  const { navigate, fetch, caches } = worker()
  const response = new Response('', { status })
  fetch.mockResolvedValue(response)
  expect(await navigate('/en/types')).toBe(response)
  expect(caches.match).not.toHaveBeenCalled()
})

it('rejects a failed download, invalid content or quota exhaustion without pruning the active cache', async () => {
  const { fire, fetch, caches, put } = worker()
  fetch.mockRejectedValueOnce(new Error('offline'))
  await expect(fire('install')).rejects.toThrow('offline')
  fetch.mockResolvedValueOnce(new Response('bad response'))
  await expect(fire('install')).rejects.toThrow('Invalid offline entry')
  expect(put).not.toHaveBeenCalled()
  put.mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
  await expect(fire('install')).rejects.toMatchObject({ name: 'QuotaExceededError' })
  expect(caches.delete).not.toHaveBeenCalled()
})

it('repairs evicted data only from the pinned entry and ignores unrelated messages', async () => {
  const { fire, caches, fetch, put } = worker()
  await fire('message', { data: { url: '/api/private' } })
  caches.match.mockResolvedValueOnce(page())
  await fire('message', { data: 'check-entry' })
  expect(fetch).not.toHaveBeenCalled()
  await fire('message', { data: 'check-entry' })
  expect(put).toHaveBeenCalledExactlyOnceWith(path, expect.any(Response))
})

it('never announces an evicted version until storage can be repaired', async () => {
  const { fire, put } = worker()
  const source = { postMessage: vi.fn() }
  put.mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
  await fire('message', { data: 'check-entry', source })
  expect(source.postMessage).not.toHaveBeenCalled()
  await fire('message', { data: 'check-entry', source })
  expect(source.postMessage).toHaveBeenCalledExactlyOnceWith('entry-ready')
})

it('does not mix versions or fabricate a ready page after cache eviction', async () => {
  const { navigate, fetch, caches } = worker()
  fetch.mockRejectedValue(new Error('offline'))
  await expect(navigate('/ja')).rejects.toThrow('offline')
  expect(caches.match).toHaveBeenCalledExactlyOnceWith(path, { cacheName })
})

it('announces only a verified waiting worker, once, and stops listening on disposal', async () => {
  const active = { state: 'activated', postMessage: vi.fn() }
  const waiting = { state: 'installed', postMessage: vi.fn() }
  const registration = Object.assign(new EventTarget(), { active, waiting })
  const sw = Object.assign(new EventTarget(), {
    register: vi.fn(async () => registration), getRegistration: async () => undefined,
  })
  const browser = Object.assign(new EventTarget(), { location: { origin }, navigator: { serviceWorker: sw } })
  const notify = vi.fn()
  const controller = new AbortController()
  await connectOffline(browser, true, notify, controller.signal)
  expect(waiting.postMessage).toHaveBeenCalledExactlyOnceWith('check-entry')
  const ready = source => sw.dispatchEvent(Object.assign(new Event('message'), { data: 'entry-ready', source }))
  ready(active)
  expect(notify).not.toHaveBeenCalled()
  ready(waiting)
  ready(waiting)
  expect(notify).toHaveBeenCalledOnce()
  controller.abort()
  registration.waiting = { ...waiting }
  ready(registration.waiting)
  expect(notify).toHaveBeenCalledOnce()
})

it('rotates only owned versions, then retires at the exact same URL with no fetch listener', async () => {
  const prior = 'poke-champions-offline-v1-0123456789abcdef0123'
  const keys = [prior, cacheName, 'plakoro', 'poke-champions-offline-v1-other']
  const current = worker()
  current.caches.keys.mockResolvedValue(keys)
  await current.fire('activate')
  expect(current.caches.delete).toHaveBeenCalledExactlyOnceWith(prior)
  const off = offlineFiles(null, 'off')
  expect(Object.keys(off)).toEqual([script.slice(1)])
  const retired = worker(off[script.slice(1)])
  retired.caches.keys.mockResolvedValue(keys)
  await retired.fire('install')
  await retired.fire('activate')
  expect(retired.caches.delete.mock.calls).toEqual([[prior], [cacheName]])
  expect(retired.self.registration.unregister).toHaveBeenCalledOnce()
  expect(retired.navigate('/ja')).toBeUndefined()
})

it('never replaces unrelated registrations or registers a disabled worker', async () => {
  const existing = { active: { scriptURL: origin + '/other-worker.js' }, update: vi.fn() }
  const serviceWorker = { register: vi.fn(), getRegistration: async () => existing }
  const browser = { navigator: { serviceWorker }, location: { origin } }
  const { signal } = new AbortController()
  await connectOffline(browser, true, vi.fn(), signal)
  await connectOffline(browser, false, vi.fn(), signal)
  expect(existing.update).not.toHaveBeenCalled()
  existing.active.scriptURL = origin + script
  await connectOffline(browser, false, vi.fn(), signal)
  expect(existing.update).toHaveBeenCalledOnce()
  expect(serviceWorker.register).not.toHaveBeenCalled()
})
