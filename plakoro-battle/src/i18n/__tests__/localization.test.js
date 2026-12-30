import { expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import { translationShape } from '../../../../scripts/translationShape.mjs'
import zh from '../locales/zh-TW.json'
import en from '../locales/en.json'
import ja from '../locales/ja.json'

it.each([['en', en], ['ja', ja]])('%s 保留所有介面翻譯鍵與插值', (_, messages) => {
  expect(translationShape(messages)).toEqual(translationShape(zh))
})

const { t } = createI18n({ legacy: false, locale: 'en', messages: { en } }).global

it.each(['You', 'Computer', 'Kai'])('英文對戰紀錄能以 %s 顯示行動者', (who) => {
  for (const key of ['start', 'win', 'extraTurn', 'moveLocked', 'moveChosenBy', 'selfDamage']) {
    const line = t('plakoro.log.' + key, { who, move: 'Surf', n: 20 })
    expect(line).toContain(who)
    expect(line).not.toMatch(/\bYou(?:['’]s| goes| wins| takes)\b/)
    if (key === 'moveLocked') expect(line).toContain('Surf')
    if (key === 'selfDamage') expect(line).toContain('20')
  }
})
