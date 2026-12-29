import { trackEvent } from './analytics'

// A rendered comparison can be several screens above the opening. Only
// count the opening when the observed text enters the visible document.
const watches = new WeakMap()
function stop(el) {
  watches.get(el)?.()
  watches.delete(el)
}
function observe(el, { value }) {
  if (typeof IntersectionObserver === 'undefined') return
  let visible = false
  function record() {
    if (!visible || document.visibilityState !== 'visible' || !el.isConnected) return
    stop(el)
    trackEvent('opening_view', { source: value.source, battle_format: value.format })
  }
  const observer = new IntersectionObserver(entries => {
    if (watches.get(el) !== cleanup) return
    const entry = entries.at(-1)
    visible = entry?.isIntersecting && entry.intersectionRatio >= 0.5
    record()
  }, { threshold: 0.5 })
  function cleanup() {
    observer.disconnect()
    document.removeEventListener('visibilitychange', record)
  }
  watches.set(el, cleanup)
  document.addEventListener('visibilitychange', record)
  observer.observe(el)
}

export const vOpeningView = {
  mounted: observe,
  updated(el, binding) {
    if (binding.value.plan === binding.oldValue.plan) return
    stop(el)
    observe(el, binding)
  },
  unmounted: stop,
}
