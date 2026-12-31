// Classic worker. offlineBuild.mjs supplies RELEASE, or null for rollback.
const prefix = 'poke-champions-offline-v1-'
const cacheName = RELEASE && prefix + RELEASE.version

async function prune() {
  const keys = await caches.keys()
  await Promise.all(keys.filter(key => key !== cacheName && key.startsWith(prefix) &&
    /^[a-f0-9]{20}$/.test(key.slice(prefix.length))).map(key => caches.delete(key)))
}

async function prepare() {
  const response = await fetch(RELEASE.path, {
    integrity: RELEASE.integrity, credentials: 'omit', cache: 'no-store',
    referrerPolicy: 'no-referrer', redirect: 'error',
  })
  if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get('content-type') || '')) {
    throw new Error('Invalid offline entry')
  }
  // Store only the pinned document. Do not retain response headers from hosting.
  const page = new Response(await response.arrayBuffer(), { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
  } })
  const cache = await caches.open(cacheName)
  await cache.put(RELEASE.path, page)
}

async function checkEntry(client) {
  if (!await caches.match(RELEASE.path, { cacheName })) await prepare()
  client?.postMessage('entry-ready')
}

function eligible(request) {
  if (request.method !== 'GET' || request.mode !== 'navigate') return false
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.hash) return false
  if (url.pathname === '/') return !url.search || /^\?app_lang=(zh-TW|en|ja)$/.test(url.search)
  if (url.search) {
    return /^\/(zh-TW|en|ja)\/types\/?$/.test(url.pathname) && /^\?view=(attack|chart|defense)$/.test(url.search)
  }
  return /^\/(zh-TW|en|ja)(\/(types|pokemon|damage-calc|battle-advisor|team-builder|speed-tiers|speed-compare))?\/?$/.test(url.pathname)
}

async function navigate(request) {
  // Never cache a navigation response, including redirects or personalized HTML.
  // A slow network can still win if the fallback was evicted.
  const network = fetch(request)
  let timer
  try {
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, 6000) })
    const response = await Promise.race([network.catch(() => null), timeout])
    // A gateway can answer even while the site itself is unavailable.
    // Keep redirects, authorization errors and missing pages intact.
    if (response && ![502, 503, 504].includes(response.status)) return response
    const page = await caches.match(RELEASE.path, { cacheName }).catch(() => null)
    return page || response || network
  } finally {
    clearTimeout(timer)
  }
}

if (RELEASE) {
  // No skipWaiting, claim or reload. The previous version owns open tabs until
  // the last one closes. A rejected install leaves that version intact.
  self.addEventListener('install', event => event.waitUntil(prepare()))
  self.addEventListener('activate', event => event.waitUntil(prune()))
  self.addEventListener('fetch', event => {
    if (eligible(event.request)) event.respondWith(navigate(event.request))
  })
  self.addEventListener('message', event => {
    if (event.data !== 'check-entry') return
    event.waitUntil(checkEntry(event.source).catch(() => {}))
  })
} else {
  // Emergency retirement has no fetch handler and never reloads a client.
  self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
  self.addEventListener('activate', event => event.waitUntil(prune().finally(() => self.registration.unregister())))
}
