// 深色／淺色主題。與主站同網域，讀寫同一個設定（poke-theme），兩邊切換時外觀一致。
import { ref, computed, watchEffect } from 'vue'

const STORAGE_KEY = 'poke-theme'
const media = window.matchMedia('(prefers-color-scheme: light)')
const systemIsLight = ref(media.matches)
media.addEventListener('change', (e) => {
  systemIsLight.value = e.matches
})

function load() {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return ['system', 'dark', 'light'].includes(v) ? v : 'system'
  } catch {
    return 'system'
  }
}

const preference = ref(load())
export const theme = computed(() => (preference.value === 'system' ? (systemIsLight.value ? 'light' : 'dark') : preference.value))

watchEffect(() => document.documentElement.setAttribute('data-theme', theme.value))

export function toggleTheme() {
  preference.value = theme.value === 'dark' ? 'light' : 'dark'
  try {
    localStorage.setItem(STORAGE_KEY, preference.value)
  } catch {
    // 記不住也不影響使用
  }
}
