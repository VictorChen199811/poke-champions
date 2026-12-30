import { expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import { translationShape } from '../../../../scripts/translationShape.mjs'
import zh from '../locales/zh-TW.json'
import en from '../locales/en.json'
import ja from '../locales/ja.json'

const reference = translationShape(zh)
for (const [locale, messages] of Object.entries({ en, ja })) {
  const { t } = createI18n({ legacy: false, locale, messages: { [locale]: messages } }).global

  it(`${locale} 保留所有翻譯鍵、插值與 SEO 參數`, () => {
    expect(translationShape(messages)).toEqual(reference)
  })

  it(`${locale} 分享文案保留隊名和遊戲名稱，避免被當作複數分支截斷`, () => {
    const text = t('teamShare.detailPage.shareText', { title: 'Rain | Sun' })
    expect(text).toContain('Rain | Sun')
    expect(text).toContain(locale === 'ja' ? 'ポケモンチャンピオンズ' : 'Pokémon Champions')
  })

  it.each([[3, 1], [4, 2]])(`${locale} 顯示選出 %i 隻與先發 %i 隻`, (picks, leads) => {
    const hint = t('battleAdvisor.resultHint', { picks, leads })
    expect(hint).toContain(String(picks))
    expect(hint).toContain(String(leads))
    expect(hint).not.toMatch(/1 leads\b|1 Pokémon are/)
  })
}
