import { describe, it, expect } from 'vitest'
import faq from '../../data/faq.json'
import cards from '../../data/cards.json'
import setupJa from '../../data/rules-setup.ja.json'
import { faqItems, setupText, tokenize, officialFaqUrl, FAQ_CATEGORIES, FAQ_SOURCE } from '../faq.js'

const tokens = (s) => [...s.matchAll(/\{\{[^}]*\}\}/g)].map((m) => m[0])
const translations = import.meta.glob('../../data/faq.*.json', { eager: true, import: 'default' })
const setups = import.meta.glob('../../data/rules-setup.*.json', { eager: true, import: 'default' })

describe('規則 Q&A 資料', () => {
  it('官方 FAQ 已匯入，相關招式卡都對得上卡片資料', () => {
    expect(faq.items.length).toBeGreaterThanOrEqual(114)
    expect(FAQ_CATEGORIES).toEqual(['basic', 'moves'])
    const moveIds = new Set(cards.moves.map((m) => m.id))
    const ids = new Set()
    for (const item of faq.items) {
      expect(ids.has(item.id), item.id).toBe(false)
      ids.add(item.id)
      expect(item.question && item.answer, item.id).toBeTruthy()
      for (const id of item.cards) expect(moveIds.has(id), `${item.id} → ${id}`).toBe(true)
      // 圖示標記只會是方向或能量
      for (const tok of tokens(item.question + item.answer)) expect(tok).toMatch(/^\{\{(face|type):[a-z]+\}\}$/)
    }
  })

  it('每一題都連回官方原文：分頁加上日文題目的文字片段', () => {
    const base = { category: 'basic', question: 'エネコロとはなんですか？', answer: '', cards: [] }
    expect(officialFaqUrl({ ...base, url: `${FAQ_SOURCE}basic/?page=2` })).toBe(
      `${FAQ_SOURCE}basic/?page=2#:~:text=${encodeURIComponent('エネコロとはなんですか？')}`,
    )
    // 舊資料沒有分頁時退回分類首頁；題目開頭是圖示、純文字太短時不加片段
    expect(officialFaqUrl({ ...base, category: 'moves', question: '{{face:stand}}の時' })).toBe(FAQ_SOURCE)
    // 翻譯後的題目也用日文原文找官方位置
    const ja = new Map(faq.items.map((i) => [i.id, i]))
    for (const item of faqItems('zh-TW')) {
      expect(item.official, item.id).toBe(officialFaqUrl(ja.get(item.id)))
      expect(item.official.startsWith(FAQ_SOURCE), item.id).toBe(true)
    }
  })

  it('內文拆成文字、換行與圖示', () => {
    expect(tokenize('A{{type:water}}{{face:handstand}}B\nC')).toEqual([
      { kind: 'text', value: 'A' },
      { kind: 'type', value: 'water' },
      { kind: 'face', value: 'handstand' },
      { kind: 'text', value: 'B' },
      { kind: 'break' },
      { kind: 'text', value: 'C' },
    ])
  })

  it('日文顯示原文；沒有翻譯的題目退回原文並標示', () => {
    const ja = faqItems('ja')
    expect(ja.every((i) => i.translated)).toBe(true)
    expect(ja[0].question).toBe(faq.items[0].question)
    const none = faqItems('xx')
    expect(none.every((i) => !i.translated && i.question)).toBe(true)
    expect(setupText('xx')).toEqual({ steps: setupJa.steps, turn: setupJa.turn })
  })

  // 翻譯檔存在時才檢查；內容由翻譯流程產生，這裡只把關結構
  for (const [path, tr] of Object.entries(translations)) {
    const locale = path.match(/faq\.(.+)\.json$/)[1]
    it(`${locale} 翻譯涵蓋每一題，圖示標記與換行和原文一致`, () => {
      const sourceIds = faq.items.map((i) => i.id).sort()
      expect(Object.keys(tr).sort()).toEqual(sourceIds)
      for (const item of faq.items) {
        for (const field of ['question', 'answer']) {
          const out = tr[item.id][field]
          expect(out, `${item.id}.${field}`).toBeTruthy()
          expect(tokens(out), `${item.id}.${field} 圖示標記`).toEqual(tokens(item[field]))
          expect(out.split('\n').length, `${item.id}.${field} 換行`).toBe(item[field].split('\n').length)
        }
      }
      expect(faqItems(locale).every((i) => i.translated)).toBe(true)
    })
  }

  for (const [path, tr] of Object.entries(setups)) {
    const locale = path.match(/rules-setup\.(.+)\.json$/)[1]
    it(`${locale} 的準備與回合流程各 6 步`, () => {
      expect(tr.steps).toHaveLength(6)
      expect(tr.turn).toHaveLength(6)
      for (const s of [...tr.steps, ...tr.turn]) expect(s).toBeTruthy()
    })
  }
})
