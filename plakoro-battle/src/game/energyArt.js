// 能量圖示的素材：彩色方塊、白色符號，以及各類型的底色。
// 雙能量晶片沒有現成的圖檔，是用底色做斜切漸層，再把兩個白色符號疊在左上與右下畫出來的。
const tiles = import.meta.glob('../assets/energy/*.png', { eager: true, import: 'default' })
const glyphs = import.meta.glob('../assets/energy/glyph/*.png', { eager: true, import: 'default' })

export const energyTile = (type) => tiles[`../assets/energy/${type}.png`] ?? null
export const energyGlyph = (type) => glyphs[`../assets/energy/glyph/${type}.png`] ?? null

// 取自彩色方塊圖檔的底色，雙能量晶片的兩半才會和單能量圖示同色
export const ENERGY_COLORS = {
  grass: '#1fac48',
  fire: '#e72148',
  water: '#0077c5',
  electric: '#fbc200',
  psychic: '#ce3a90',
  fighting: '#ee7300',
  dark: '#007d97',
  steel: '#8a8fa7',
  flying: '#49bdea',
}

/** 雙能量晶片的底：左上是第一種能量、右下是第二種；兩種相同時就是單色 */
export function chipBackground(a, b) {
  const ca = ENERGY_COLORS[a] ?? '#888'
  const cb = ENERGY_COLORS[b] ?? '#888'
  return ca === cb ? ca : `linear-gradient(135deg, ${ca} 49%, ${cb} 51%)`
}
