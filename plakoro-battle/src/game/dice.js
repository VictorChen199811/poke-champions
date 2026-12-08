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

// 每隻寶可夢的代表骰：優先用不透明的原色、A 款（或沒有分款的套組骰）
const FINISH_RANK = { standard: 0, clear: 1, glitter: 2 }
const rank = (d) => FINISH_RANK[d.finish] * 10 + (d.variant === 'B' ? 1 : 0)
const mainDice = new Map()
for (const d of DICE) {
  const cur = mainDice.get(d.pokemon)
  if (!cur || rank(d) < rank(cur)) mainDice.set(d.pokemon, d)
}
/** 寶可夢在站內顯示用的圖片：牠的角色骰照片（縮圖）；沒有骰子資料時回傳空字串 */
export const pokemonDiceImage = (pokemonId) => {
  const d = mainDice.get(pokemonId)
  return d ? diceImage(d.thumb) : ''
}
/** 同一顆代表骰原尺寸照片的檔名（分享預覽圖用，在 images/dice/ 底下）；沒有骰子資料時回傳空字串 */
export const pokemonDicePhotoFile = (pokemonId) => mainDice.get(pokemonId)?.image ?? ''
