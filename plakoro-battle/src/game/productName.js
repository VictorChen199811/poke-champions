// 商品名稱的組字規則（不依賴 Vue），畫面（useProductName）與建置時產生的靜態頁共用。
// 日文用官方原名，其他語言用分類、編號、寶可夢、顏色組出來。

/**
 * @param {object} p 商品資料
 * @param {{ locale: string, t: Function, terms: object, pokemonLabel: (id: string) => string }} ctx
 */
export function formatProductName(p, { locale, t, terms, pokemonLabel }) {
  if (locale === 'ja') return p.nameJa.replace(/\s+/g, ' ')
  const paren = (s) => (locale === 'en' ? ` (${s})` : `（${s}）`)
  const names = (ids) => ids.map(pokemonLabel).join(locale === 'en' ? ', ' : '・')
  if (p.category === 'goods') {
    const detail = p.color ? terms.colors[p.color] : names(p.featured)
    return `${terms.goods[p.goods] ?? p.nameJa}${detail ? paren(detail) : ''}`
  }
  if (p.category === 'explore') return t('product.explore', { no: p.no })
  if (p.deluxe) return `${t('product.dxStart', { no: p.no })}${paren(names(p.featured))}`
  return t(`product.${p.category}`, { no: p.no, name: pokemonLabel(p.featured[0]) })
}
