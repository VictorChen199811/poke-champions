import { watch } from 'vue'
import { useConsent } from '../composables/useConsent'
import { hasAnalyticsConsent, trackEvent } from './analytics'
import { recordInstallView } from './installSession'

const cleanup = new WeakMap()

export const vInstallView = {
  mounted(el, { value: entry }) {
    if (typeof IntersectionObserver === 'undefined') return
    const stop = watch(useConsent().choice, (choice, _, onCleanup) => {
      if (choice !== 'granted') return
      let visible = false
      let active = true
      function record() {
        if (!active || !visible || !el.isConnected || document.visibilityState !== 'visible' ||
            !hasAnalyticsConsent()) return
        recordInstallView(entry, () => trackEvent('pwa_install_view', { install_entry: entry }))
      }
      const observer = new IntersectionObserver(entries => {
        const latest = entries.at(-1)
        visible = latest?.isIntersecting && latest.intersectionRatio >= 0.5
        record()
      }, { threshold: 0.5 })
      observer.observe(el)
      document.addEventListener('visibilitychange', record)
      onCleanup(() => {
        active = false
        observer.disconnect()
        document.removeEventListener('visibilitychange', record)
      })
    }, { immediate: true, flush: 'sync' })
    cleanup.set(el, stop)
  },
  unmounted(el) {
    cleanup.get(el)?.()
    cleanup.delete(el)
  },
}
