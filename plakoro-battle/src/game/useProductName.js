// 商品名稱：日文用官方原名，其他語言用分類、編號、寶可夢、顏色組出來。商品一覽與骰子圖鑑共用。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePlakoroText } from './usePlakoroText.js'
import { PRODUCTS, productTerms } from './products.js'
import { formatProductName } from './productName.js'

const byId = new Map(PRODUCTS.map((p) => [p.id, p]))

export function useProductName() {
  const { t, locale } = useI18n()
  const text = usePlakoroText()
  const terms = computed(() => productTerms(locale.value))
  const paren = (s) => (locale.value === 'en' ? ` (${s})` : `（${s}）`)
  const names = (ids) => ids.map(text.pokemonLabel).join(locale.value === 'en' ? ', ' : '・')

  function productName(productOrId) {
    const p = typeof productOrId === 'string' ? byId.get(productOrId) : productOrId
    if (!p) return String(productOrId)
    return formatProductName(p, { locale: locale.value, t, terms: terms.value, pokemonLabel: text.pokemonLabel })
  }

  return { productName, terms, paren, names }
}
