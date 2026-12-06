// 商品名稱：日文用官方原名，其他語言用分類、編號、寶可夢、顏色組出來。商品一覽與骰子圖鑑共用。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePlakoroText } from './usePlakoroText.js'
import { PRODUCTS, productTerms } from './products.js'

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
    if (locale.value === 'ja') return p.nameJa.replace(/\s+/g, ' ')
    if (p.category === 'goods') {
      const detail = p.color ? terms.value.colors[p.color] : names(p.featured)
      return `${terms.value.goods[p.goods] ?? p.nameJa}${detail ? paren(detail) : ''}`
    }
    if (p.category === 'explore') return t('product.explore', { no: p.no })
    if (p.deluxe) return `${t('product.dxStart', { no: p.no })}${paren(names(p.featured))}`
    return t(`product.${p.category}`, { no: p.no, name: text.pokemonLabel(p.featured[0]) })
  }

  return { productName, terms, paren, names }
}
