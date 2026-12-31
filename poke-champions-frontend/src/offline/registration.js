const script = '/poke-offline-sw.js'

// Leave a pre-existing, unrelated root registration alone. A disabled build
// only asks an existing installation to check for its cleanup script.
export async function connectOffline(browser, enabled, notify, signal) {
  const sw = browser.navigator.serviceWorker
  if (!sw) return
  const existing = await sw.getRegistration('/')
  const ours = new URL(script, browser.location.origin).href
  if (signal.aborted || [existing?.active, existing?.waiting, existing?.installing]
    .some(worker => worker && worker.scriptURL !== ours)) return
  if (!enabled) {
    if (existing) await existing.update()
    return
  }
  const registration = await sw.register(script, { scope: '/', updateViaCache: 'none' })
  if (signal.aborted) return
  let announced
  sw.addEventListener('message', event => {
    const { waiting } = registration
    if (event.data !== 'entry-ready' || !waiting || event.source !== waiting || announced === waiting) return
    announced = waiting
    notify()
  }, { signal })
  function check() {
    const { active, waiting } = registration
    if (active && waiting?.state === 'installed') waiting.postMessage('check-entry')
    else if (active?.state === 'activated') active.postMessage('check-entry')
  }
  function watchInstall() {
    const worker = registration.installing
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') check()
    }, { signal })
  }
  registration.addEventListener('updatefound', watchInstall, { signal })
  watchInstall()
  check()
  browser.addEventListener('online', () => {
    registration.update().catch(() => {})
    check()
  }, { signal })
}
