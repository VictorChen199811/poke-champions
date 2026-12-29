import { createApp } from 'vue'
import './style.css'
import App from './App.vue'
import router from './router'
import i18n, { SUPPORTED_LOCALES, detectLocale, loadLocale } from './i18n'
import { captureGaDebug } from './utils/analytics'
import { useAppInstall } from './composables/useAppInstall'

useAppInstall()
captureGaDebug()

// 先載入這次要顯示的語言再掛載（網址有語系就用網址的，否則用偵測結果），避免畫面先露出翻譯 key
const urlLocale = window.location.pathname.split('/')[1]
const initialLocale = SUPPORTED_LOCALES.includes(urlLocale) ? urlLocale : detectLocale()
i18n.global.locale.value = initialLocale

loadLocale(initialLocale)
  .catch((err) => console.error('[i18n] 語言檔載入失敗', err))
  .finally(() => {
    createApp(App).use(router).use(i18n).mount('#app')
  })
