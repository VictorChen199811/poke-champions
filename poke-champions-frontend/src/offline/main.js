import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import { launchLocale, SUPPORTED_LOCALES } from '../utils/appLaunch.js'
import '../style.css'
import OfflineTypes from './OfflineTypes.vue'

export function mountOffline(damage = null) {
  const messages = JSON.parse(document.getElementById('messages').textContent)
  const requested = location.pathname.split('/')[1]
  let saved
  try { saved = localStorage.getItem('poke-lang') } catch {}
  const locale = SUPPORTED_LOCALES.includes(requested)
    ? requested
    : launchLocale(saved, new URLSearchParams(location.search).get('app_lang'), navigator.language)

  document.documentElement.lang = locale
  createApp(OfflineTypes, { damage }).use(createI18n({ legacy: false, locale, messages })).mount('#offline')
}
