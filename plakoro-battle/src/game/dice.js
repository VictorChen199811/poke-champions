// 骰子圖鑑的資料：官方角色骰清單（dice.json），加上篩選用的來源分組。
import data from '../data/dice.json'
import cards from '../data/cards.json'

const typeOf = new Map(cards.pokemon.map((p) => [p.id, p.type]))

/** 來源分組：探險盒組每一彈各自一組（eb01、eb02…），其餘依商品分類 */
export function sourceGroup(product) {
  if (product.startsWith('eb')) return product
  if (product.startsWith('stdx')) return 'dxStart'
  if (product.startsWith('es')) return 'evolution'
  if (product.startsWith('st')) return 'start'
  return 'goods'
}

export const DICE = data.dice.map((d) => ({ ...d, group: sourceGroup(d.product) }))
export const DICE_SOURCE_URL = data.source

const ORDER = ['start', 'dxStart', 'evolution']
export const DICE_SOURCES = [...new Set(DICE.map((d) => d.group))].sort((a, b) => {
  const ia = ORDER.indexOf(a)
  const ib = ORDER.indexOf(b)
  // 套組類照固定順序排前面，探險盒組依編號排後面
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  return a.localeCompare(b)
})
export const DICE_FINISHES = ['standard', 'clear', 'glitter'].filter((f) => DICE.some((d) => d.finish === f))
export const DICE_TYPES = [...new Set(DICE.map((d) => typeOf.get(d.pokemon)))]

export const diceImage = (file) => `${import.meta.env.BASE_URL}images/dice/${file}`
