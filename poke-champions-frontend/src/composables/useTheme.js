import { ref, computed, watchEffect } from 'vue'

const STORAGE_KEY = 'poke-theme'
const VALID = ['system', 'dark', 'light']

const mediaQuery = typeof window !== 'undefined'
  ? window.matchMedia('(prefers-color-scheme: light)')
  : null

const systemIsLight = ref(mediaQuery?.matches ?? false)

if (mediaQuery) {
  mediaQuery.addEventListener('change', (e) => {
    systemIsLight.value = e.matches
  })
}

function loadSaved() {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return VALID.includes(v) ? v : 'system'
  } catch { return 'system' }
}

const preference = ref(loadSaved())

const resolvedTheme = computed(() => {
  if (preference.value === 'system') return systemIsLight.value ? 'light' : 'dark'
  return preference.value
})

function applyToDOM(theme) {
  document.documentElement.setAttribute('data-theme', theme)
}

watchEffect(() => applyToDOM(resolvedTheme.value))

export function useTheme() {
  function setTheme(val) {
    if (!VALID.includes(val)) return
    preference.value = val
    try { localStorage.setItem(STORAGE_KEY, val) } catch {}
  }

  function cycleTheme() {
    const order = ['system', 'light', 'dark']
    const idx = order.indexOf(preference.value)
    setTheme(order[(idx + 1) % order.length])
  }

  return { preference, resolvedTheme, setTheme, cycleTheme }
}
