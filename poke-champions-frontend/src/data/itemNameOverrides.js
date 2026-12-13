/**
 * 持有物名稱的前端修正：後端資料缺少或寫錯的日文名稱，在名冊 API 回傳後補上。
 *
 * 來源：官方的使用可能道具名單（日文版與英文版逐項對照，2026-12-13 取得）
 *   https://web-view.app.pokemonchampions.jp/battle/pages/events/rs179440087330payxlf/ja/item.html
 *
 * 背景：日文名稱原本由 PokeAPI 同步，但新的 Mega 進化石 PokeAPI 沒有資料，所以是空的；
 * 另有幾顆的名稱和官方不同（官方會省略寶可夢名稱結尾的長音或「ン」，例如 ピクシー → ピクシナイト）。
 * 沒有日文名稱時，畫面會退回顯示中文名稱。
 *
 * 後端資料修正後，這裡對應的項目就可以刪掉（修正值和後端相同時不會有任何影響）。
 */
export const ITEM_JAPANESE_NAME_OVERRIDES = Object.freeze({
  // 後端沒有日文名稱
  eelektrossite: 'シビルドナイト',
  falinksite: 'タイレーツナイト',
  scolipite: 'ペンドラナイト',
  dragalgite: 'ドラミドナイト',
  scraftinite: 'ズルズキナイト',
  pyroarite: 'カエンジシナイト',
  malamarite: 'カラマネナイト',
  barbaracite: 'ガメノデスナイト',
  'raichunite-x': 'ライチュウナイトＸ',
  'raichunite-y': 'ライチュウナイトＹ',
  staraptite: 'ムクホークナイト',
  heatranite: 'ヒードラナイト',
  latiosite: 'ラティオスナイト',
  latiasite: 'ラティアスナイト',
  tatsugirinite: 'シャリタツナイト',
  // 後端的日文名稱和官方不同
  clefablite: 'ピクシナイト',
  drampanite: 'ジジーロナイト',
  emboarite: 'エンブオナイト',
  dragoninite: 'カイリュナイト',
  starminite: 'スターミナイト',
  chesnaughtite: 'ブリガロナイト',
  scovillainite: 'スコヴィラナイト',
  delphoxite: 'マフォクシナイト',
})

/** 單一持有物：有修正值就換掉 japaneseName，其餘欄位不動；不是物件或沒有對應項目時原樣回傳 */
export function applyItemNameOverride(item) {
  if (!item || typeof item !== 'object') return item
  const japaneseName = ITEM_JAPANESE_NAME_OVERRIDES[String(item.name || '').toLowerCase()]
  return japaneseName && item.japaneseName !== japaneseName ? { ...item, japaneseName } : item
}

export function applyItemNameOverrides(items) {
  return Array.isArray(items) ? items.map(applyItemNameOverride) : items
}

/**
 * 後端持有物圖鑑裡沒有、但官方名單列為可使用的道具（同一份官方名單的英文、日文、繁中版逐項對照）。
 * 只用來在環境統計等畫面把統計資料裡的道具代碼換成各語言的名稱；沒有效果說明與分類，
 * 所以不會加進組隊時的道具選單。後端補上這些道具後，以後端資料為準。
 */
export const ITEM_DISPLAY_FALLBACKS = Object.freeze([
  { name: 'choice-band', displayName: 'Choice Band', japaneseName: 'こだわりハチマキ', chineseName: '講究頭帶' },
  { name: 'leek', displayName: 'Leek', japaneseName: 'ながねぎ', chineseName: '大蔥' },
  { name: 'toxic-orb', displayName: 'Toxic Orb', japaneseName: 'どくどくだま', chineseName: '劇毒寶珠' },
  { name: 'flame-orb', displayName: 'Flame Orb', japaneseName: 'かえんだま', chineseName: '火焰寶珠' },
  { name: 'choice-specs', displayName: 'Choice Specs', japaneseName: 'こだわりメガネ', chineseName: '講究眼鏡' },
  { name: 'rocky-helmet', displayName: 'Rocky Helmet', japaneseName: 'ゴツゴツメット', chineseName: '凸凸頭盔' },
  { name: 'air-balloon', displayName: 'Air Balloon', japaneseName: 'ふうせん', chineseName: '氣球' },
  { name: 'red-card', displayName: 'Red Card', japaneseName: 'レッドカード', chineseName: '紅牌' },
  { name: 'binding-band', displayName: 'Binding Band', japaneseName: 'しめつけバンド', chineseName: '緊綁束帶' },
  { name: 'eject-button', displayName: 'Eject Button', japaneseName: 'だっしゅつボタン', chineseName: '逃脫按鍵' },
  { name: 'normal-gem', displayName: 'Normal Gem', japaneseName: 'ノーマルジュエル', chineseName: '一般寶石' },
  { name: 'weakness-policy', displayName: 'Weakness Policy', japaneseName: 'じゃくてんほけん', chineseName: '弱點保險' },
  { name: 'assault-vest', displayName: 'Assault Vest', japaneseName: 'とつげきチョッキ', chineseName: '突擊背心' },
  { name: 'salamencite', displayName: 'Salamencite', japaneseName: 'ボーマンダナイト', chineseName: '暴飛龍進化石' },
  { name: 'adrenaline-orb', displayName: 'Adrenaline Orb', japaneseName: 'ビビリだま', chineseName: '膽怯球' },
  { name: 'terrain-extender', displayName: 'Terrain Extender', japaneseName: 'グランドコート', chineseName: '大地膜' },
  { name: 'electric-seed', displayName: 'Electric Seed', japaneseName: 'エレキシード', chineseName: '電氣種子' },
  { name: 'psychic-seed', displayName: 'Psychic Seed', japaneseName: 'サイコシード', chineseName: '精神種子' },
  { name: 'misty-seed', displayName: 'Misty Seed', japaneseName: 'ミストシード', chineseName: '薄霧種子' },
  { name: 'grassy-seed', displayName: 'Grassy Seed', japaneseName: 'グラスシード', chineseName: '青草種子' },
  { name: 'mirror-herb', displayName: 'Mirror Herb', japaneseName: 'ものまねハーブ', chineseName: '模仿香草' },
  { name: 'absolite-z', displayName: 'Absolite Z', japaneseName: 'アブソルナイトＺ', chineseName: '阿勃梭魯進化石Ｚ' },
  { name: 'garchompite-z', displayName: 'Garchompite Z', japaneseName: 'ガブリアスナイトＺ', chineseName: '烈咬陸鯊進化石Ｚ' },
  { name: 'lucarionite-z', displayName: 'Lucarionite Z', japaneseName: 'ルカリオナイトＺ', chineseName: '路卡利歐進化石Ｚ' },
  { name: 'golisopite', displayName: 'Golisopite', japaneseName: 'グソクムシャナイト', chineseName: '具甲武者進化石' },
  { name: 'baxcalibrite', displayName: 'Baxcalibrite', japaneseName: 'セグレイブナイト', chineseName: '戟脊龍進化石' },
])
