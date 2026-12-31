import { afterEach, expect, it, vi } from 'vitest'
import i18n, { detectLocale, rememberLocale, setLocale } from '../index.js'

afterEach(() => {
  vi.unstubAllGlobals()
  i18n.global.locale.value = 'zh-TW'
})

it('PLAKORO 分享網址使用當頁語系，只有手動選擇會改寫主站啟動偏好', () => {
  const storage = new Map([['poke-lang', 'en']])
  vi.stubGlobal('localStorage', { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) })
  vi.stubGlobal('document', { documentElement: {} })
  setLocale('ja')
  expect(document.documentElement.lang).toBe('ja')
  expect(i18n.global.locale.value).toBe('ja')
  expect(detectLocale()).toBe('en')
  rememberLocale('zh-TW')
  setLocale('en')
  rememberLocale('invalid')
  expect(detectLocale()).toBe('zh-TW')
})

it('沒有偏好時，開啟日文網址不會覆蓋安裝語系', () => {
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', { setItem })
  vi.stubGlobal('document', { documentElement: {} })
  setLocale('ja')
  expect(setItem).not.toHaveBeenCalled()
})
