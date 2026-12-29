import { computed, ref, shallowRef } from 'vue'

export function installPlatform({ userAgent = '', maxTouchPoints = 0 }) {
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios'
  if (/Android/.test(userAgent)) return 'android'
  return 'desktop'
}

// Capture the one-use event before the locale and the first route finish loading.
export function createAppInstall(browser) {
  const display = browser.matchMedia('(display-mode: standalone), (display-mode: minimal-ui)')
  const platform = installPlatform(browser.navigator)
  const installed = ref(display.matches || browser.navigator.standalone === true)
  const pending = shallowRef(null)
  const guideOpen = ref(false)
  const prompting = ref(false)
  const canPrompt = computed(() => !!pending.value)

  function markInstalled() {
    installed.value = true
    pending.value = null
    guideOpen.value = false
  }
  function capture(event) {
    if (display.matches || browser.navigator.standalone) return
    event.preventDefault()
    installed.value = false
    pending.value = event
  }
  function onDisplayChange(event) {
    if (event.matches) markInstalled()
  }

  browser.addEventListener('beforeinstallprompt', capture)
  browser.addEventListener('appinstalled', markInstalled)
  display.addEventListener?.('change', onDisplayChange)

  async function install() {
    if (installed.value || prompting.value) return
    const event = pending.value
    if (!event) {
      guideOpen.value = true
      return
    }
    prompting.value = true
    pending.value = null
    guideOpen.value = false
    try {
      await event.prompt()
      const choice = await event.userChoice
      if (choice?.outcome === 'accepted') markInstalled()
    } catch {
      if (!installed.value) guideOpen.value = true
    } finally {
      prompting.value = false
    }
  }

  function dispose() {
    browser.removeEventListener('beforeinstallprompt', capture)
    browser.removeEventListener('appinstalled', markInstalled)
    display.removeEventListener?.('change', onDisplayChange)
  }
  return { platform, installed, guideOpen, prompting, canPrompt, install, dispose }
}

let state
export function useAppInstall() {
  return state ??= createAppInstall(window)
}
if (import.meta.hot) import.meta.hot.dispose(() => state?.dispose())
