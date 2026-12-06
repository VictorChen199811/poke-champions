// 商品的價格與發售日文字。商品一覽的卡片與商品詳情彈窗共用。
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useProductName } from './useProductName.js'

export function useProductFormat() {
  const { t, locale } = useI18n()
  const { terms } = useProductName()

  const dateFormat = computed(() => ({
    day: new Intl.DateTimeFormat(locale.value, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }),
    month: new Intl.DateTimeFormat(locale.value, { year: 'numeric', month: 'long' }),
  }))
  function releaseText(p) {
    const { date, precision } = p.release
    if (!date) return t('products.noDate')
    if (precision === 'day') return dateFormat.value.day.format(new Date(`${date}T00:00:00`))
    // 只公布到月份的是預定發售
    return t('products.planned', { date: dateFormat.value.month.format(new Date(`${date}-01T00:00:00`)) })
  }
  const priceText = (p) =>
    p.priceTaxIncluded == null
      ? t('products.noPrice')
      : `${t('products.yen', { n: p.priceTaxIncluded.toLocaleString(locale.value) })}${locale.value === 'en' ? ` (${terms.value.labels.taxIncluded})` : `（${terms.value.labels.taxIncluded}）`}`

  return { releaseText, priceText }
}
