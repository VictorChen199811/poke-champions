import { describe, expect, it } from 'vitest'
import { dataTodos } from '../plakoroDataStatus'

describe('dataTodos', () => {
  it('列出缺晶片的商品、未確認的晶片與缺翻譯的題數，周邊不算缺晶片', () => {
    const todos = dataTodos({
      products: { products: [{ id: 'st01', category: 'starter' }, { id: 'st02', category: 'starter' }, { id: 'eb01', category: 'explore' }, { id: 'goods01', category: 'goods' }] },
      chips: { products: { st01: { verified: false } }, randomPacks: { eb01: { contents: { pikachu: { verified: true }, eevee: {} } } } },
      faq: { items: [{ id: 'a' }, { id: 'b' }] },
      faqTranslations: { en: { a: { question: 'q', answer: 'a' }, b: { question: 'q' } }, 'zh-TW': { a: { question: 'q', answer: 'a' }, b: { question: 'q', answer: 'a' } } },
    })
    expect(todos.missingChips.map((p) => p.id)).toEqual(['st02'])
    expect(todos.unverifiedChips).toEqual(['st01', 'eb01:eevee'])
    expect(todos.missingFaq).toEqual([{ locale: 'en', count: 1 }, { locale: 'zh-TW', count: 0 }])
  })
})
