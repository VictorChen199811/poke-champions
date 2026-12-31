import { computed, ref, shallowRef } from 'vue'
import { hasAnalyticsConsent, trackEvent } from '../utils/analytics'
import { consentRevision } from '../utils/installSession'

export function installPlatform({ userAgent = '', maxTouchPoints = 0 }) {
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios'
  if (/Android/.test(userAgent)) return 'android'
  return 'desktop'
}

// Capture the one-use event before the locale and the first route finish loading.
export function createAppInstall(browser) {
  const display = browser.matchMedia('(display-mode: standalone), (display-mode: minimal-ui)')
  const platform = installPlatform(browser.navigator)
  // Accepting an install does not move the current browser tab into app mode.
  const standalone = ref(display.matches || browser.navigator.standalone === true)
  const installed = ref(standalone.value)
  const pending = shallowRef(null)
  const guideOpen = ref(false)
  const prompting = ref(false)
  const canPrompt = computed(() => !!pending.value)
  const initialConsent = hasAnalyticsConsent() ? consentRevision() : null
  const coldStart = installed.value && browser.performance?.getEntriesByType?.('navigation')[0]?.type === 'navigate'
  let launched = false
  let promptSource

  // Called once the initial locale redirect has completed, never on resume.
  function recordLaunch() {
    if (!coldStart || launched) return
    launched = true
    if (initialConsent === consentRevision()) trackEvent('pwa_launch')
  }

  function markInstalled() {
    installed.value = true
    pending.value = null
    guideOpen.value = false
  }
  function capture(event) {
    if (standalone.value) return
    event.preventDefault()
    installed.value = false
    pending.value = event
  }
  function onInstalled() {
    markInstalled()
    if (!promptSource || promptSource.token === consentRevision()) {
      trackEvent('pwa_installed', { install_entry: promptSource?.entry ?? 'unknown' })
    }
    promptSource = undefined
  }
  function onDisplayChange(event) {
    standalone.value = event.matches || browser.navigator.standalone === true
    if (standalone.value) markInstalled()
  }

  browser.addEventListener('beforeinstallprompt', capture)
  browser.addEventListener('appinstalled', onInstalled, { once: true })
  display.addEventListener?.('change', onDisplayChange)

  async function install(entry) {
    if (installed.value || prompting.value) return
    const token = hasAnalyticsConsent() ? consentRevision() : null
    const report = (name, extra) => {
      if (token === consentRevision()) trackEvent(name, { install_entry: entry, ...extra })
    }
    function showGuide() {
      if (guideOpen.value || installed.value) return
      guideOpen.value = true
      report('pwa_guide_view')
    }
    report('pwa_install_click')
    const event = pending.value
    if (!event) {
      showGuide()
      return
    }
    promptSource = { entry, token }
    prompting.value = true
    pending.value = null
    guideOpen.value = false
    try {
      await event.prompt()
      const choice = await event.userChoice
      const result = choice?.outcome
      if (result === 'accepted') markInstalled()
      else promptSource = undefined
      report('pwa_prompt_result', { prompt_result: ['accepted', 'dismissed'].includes(result) ? result : 'error' })
    } catch {
      promptSource = undefined
      report('pwa_prompt_result', { prompt_result: 'error' })
      showGuide()
    } finally {
      prompting.value = false
    }
  }

  function dispose() {
    browser.removeEventListener('beforeinstallprompt', capture)
    browser.removeEventListener('appinstalled', onInstalled)
    display.removeEventListener?.('change', onDisplayChange)
  }
  return { platform, standalone, installed, guideOpen, prompting, canPrompt, install, recordLaunch, dispose }
}

let state
export function useAppInstall() {
  return state ??= createAppInstall(window)
}
if (import.meta.hot) import.meta.hot.dispose(() => state?.dispose())
