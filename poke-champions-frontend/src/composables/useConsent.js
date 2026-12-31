import { ref } from 'vue'
import { clearBuilderSession } from '../utils/builderSession'
import { clearInstallSession } from '../utils/installSession'

/**
 * GA／廣告的同意狀態（Google Consent Mode v2）。
 * index.html 先以「全部拒絕」為預設；這裡記錄使用者的選擇並通知 gtag。
 */
export const CONSENT_STORAGE_KEY = 'poke-consent'
const CONSENT_FIELDS = ['ad_storage', 'ad_user_data', 'ad_personalization', 'analytics_storage']

function readStored() {
  try {
    const v = localStorage.getItem(CONSENT_STORAGE_KEY)
    return v === 'granted' || v === 'denied' ? v : null
  } catch {
    return null
  }
}

const choice = ref(readStored())
const bannerOpen = ref(choice.value === null)

function clearAnalyticsSessions() {
  clearBuilderSession()
  clearInstallSession()
}

function pushConsent(value) {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return
  try {
    window.gtag('consent', 'update', Object.fromEntries(CONSENT_FIELDS.map((k) => [k, value])))
  } catch { /* A blocked tag must not prevent withdrawal. */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== CONSENT_STORAGE_KEY) return
    const value = readStored()
    if (value !== 'granted') clearAnalyticsSessions()
    pushConsent(value || 'denied')
    choice.value = value
    bannerOpen.value = value == null
  })
}

export function useConsent() {
  function setChoice(value) {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, value)
    } catch {
      /* 私密模式等情況寫不進去，仍然套用到本次瀏覽 */
    }
    if (value !== 'granted') clearAnalyticsSessions()
    // Synchronous subscribers must see the persisted choice and updated tag.
    pushConsent(value)
    choice.value = value
    bannerOpen.value = false
  }

  return {
    choice,
    bannerOpen,
    accept: () => setChoice('granted'),
    decline: () => setChoice('denied'),
    openSettings: () => { bannerOpen.value = true },
  }
}
