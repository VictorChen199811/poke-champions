// 顯示用名稱。資料檔只存官方日文原名；這裡補上中文與英文。
// 電玩裡原本就有的招式沿用寶可夢官方譯名，PLAKORO 原創招式為本站自譯。

// 寶可夢圖片直接連到寶可夢官方圖鑑的圖檔，本站不存放圖片
const IMG = 'https://zukan.pokemon.co.jp/zukan-api/up/images/index/'

/** 寶可夢：全國圖鑑編號、圖片與各語言名稱 */
export const POKEMON = {
  bulbasaur: { dex: 1, image: IMG + '7b705082db2e24dd4ba25166dac84e0a.png', 'zh-TW': '妙蛙種子', en: 'Bulbasaur' },
  charmander: { dex: 4, image: IMG + '89953014f442146518ef45787d9bb0a4.png', 'zh-TW': '小火龍', en: 'Charmander' },
  squirtle: { dex: 7, image: IMG + '17388b7f608671656716ab509ee0fa05.png', 'zh-TW': '傑尼龜', en: 'Squirtle' },
  pikachu: { dex: 25, image: IMG + '5bb0cfd44302cd4df0c0c88d37457931.png', 'zh-TW': '皮卡丘', en: 'Pikachu' },
  eevee: { dex: 133, image: IMG + '326507f5595907c72d74ac8ea686a6ce.png', 'zh-TW': '伊布', en: 'Eevee' },
  mew: { dex: 151, image: IMG + '7659ce2b6e793d5df430205199c7203a.png', 'zh-TW': '夢幻', en: 'Mew' },
  gengar: { dex: 94, image: IMG + '72c82f8be362d1b53ae308d706728411.png', 'zh-TW': '耿鬼', en: 'Gengar' },
  metagross: { dex: 376, image: IMG + '5ffae3dea956fddfeeb55d5c50060a08.png', 'zh-TW': '巨金怪', en: 'Metagross' },
  lucario: { dex: 448, image: IMG + '8037e4cc218b880b5552d4b91979d746.png', 'zh-TW': '路卡利歐', en: 'Lucario' },
  altaria: { dex: 334, image: IMG + '981d0590832e60e590f2a0ef73f3c75b.png', 'zh-TW': '七夕青鳥', en: 'Altaria' },
  dragonite: { dex: 149, image: IMG + '44b8a5591aa246b6a3aa1572481a8c6d.png', 'zh-TW': '快龍', en: 'Dragonite' },
}

/** 招式：日文原名 → [繁體中文, 英文] */
export const MOVES = {
  つるのムチ: ['藤鞭', 'Vine Whip'],
  はっぱカッター: ['飛葉快刀', 'Razor Leaf'],
  やどりぎのタネ: ['寄生種子', 'Leech Seed'],
  くさむすび: ['打草結', 'Grass Knot'],
  とつげき: ['突擊', 'Charge'],
  ギガドレイン: ['終極吸取', 'Giga Drain'],
  アシッドボム: ['酸液炸彈', 'Acid Spray'],
  ひのこ: ['火花', 'Ember'],
  ヒートアップ: ['升溫', 'Heat Up'],
  かえんほうしゃ: ['噴射火焰', 'Flamethrower'],
  ほのおのキバ: ['火焰牙', 'Fire Fang'],
  フレアストーム: ['閃焰風暴', 'Flare Storm'],
  かみなりパンチ: ['雷電拳', 'Thunder Punch'],
  メタルクロー: ['金屬爪', 'Metal Claw'],
  みずでっぽう: ['水槍', 'Water Gun'],
  からにこもる: ['縮入殼中', 'Withdraw'],
  みずのはどう: ['水之波動', 'Water Pulse'],
  シェルアタック: ['硬殼攻擊', 'Shell Attack'],
  バブルこうせん: ['泡沫光線', 'Bubble Beam'],
  ハイドロアンガー: ['水流暴怒', 'Hydro Anger'],
  マッドショット: ['泥巴射擊', 'Mud Shot'],
  かじる: ['啃咬', 'Gnaw'],
  でんきショック: ['電擊', 'Thunder Shock'],
  エレキラッシュ: ['電擊連打', 'Electro Rush'],
  '10まんボルト': ['十萬伏特', 'Thunderbolt'],
  かみなり: ['打雷', 'Thunder'],
  ボルテッカー: ['伏特攻擊', 'Volt Tackle'],
  アイアンテール: ['鐵尾', 'Iron Tail'],
  ガスでつつむ: ['毒氣包圍', 'Gas Shroud'],
  ホロウショット: ['虛空射擊', 'Hollow Shot'],
  まっさかさま: ['倒栽蔥', 'Upside Down'],
  かげしばり: ['影子束縛', 'Shadow Bind'],
  ヘドロばくだん: ['污泥炸彈', 'Sludge Bomb'],
  ファントムトリック: ['幻影戲法', 'Phantom Trick'],
  サイコウェーブ: ['精神波', 'Psywave'],
  しっぽではたく: ['尾巴拍打', 'Tail Slap'],
  たいあたり: ['撞擊', 'Tackle'],
  とっしん: ['猛撞', 'Take Down'],
  はねまわる: ['活蹦亂跳', 'Bounce Around'],
  ぜんりょくダッシュ: ['全力衝刺', 'Full Dash'],
  あまえる: ['撒嬌', 'Charm'],
  かみつく: ['咬住', 'Bite'],
  りゅうのはどう: ['龍之波動', 'Dragon Pulse'],
  ツメできりさく: ['利爪撕裂', 'Claw Slash'],
  たたきつぶす: ['砸扁', 'Smash Down'],
  ドラゴンブラスト: ['龍之爆破', 'Dragon Blast'],
  スケイルプレス: ['鱗片重壓', 'Scale Press'],
  ハリケーンテール: ['颶風之尾', 'Hurricane Tail'],
  しんそく: ['神速', 'Extreme Speed'],
  ねんりき: ['念力', 'Confusion'],
  サイケこうせん: ['幻象光線', 'Psybeam'],
  バリアー: ['屏障', 'Barrier'],
  メモリースキップ: ['記憶跳躍', 'Memory Skip'],
  サイコショット: ['精神射擊', 'Psyshot'],
  サイコキネシス: ['精神強念', 'Psychic'],
  リフレクション: ['反射', 'Reflection'],
  つつく: ['啄', 'Peck'],
  ふわふわひこう: ['輕飄飛行', 'Fluffy Flight'],
  はねやすめ: ['羽棲', 'Roost'],
  つばめがえし: ['燕返', 'Aerial Ace'],
  そらをとぶ: ['飛翔', 'Fly'],
  ゴッドバード: ['神鳥猛擊', 'Sky Attack'],
  ムーンフォース: ['月亮之力', 'Moonblast'],
  ビーム: ['光束', 'Beam'],
  しそくえんざん: ['四則運算', 'Four-Way Calculation'],
  ワイドプレス: ['廣域重壓', 'Wide Press'],
  ストレートスタンプ: ['直線踩踏', 'Straight Stamp'],
  コメットパンチ: ['彗星拳', 'Meteor Mash'],
  ヘビーボンバー: ['重磅衝撞', 'Heavy Slam'],
  だいばくはつ: ['大爆炸', 'Explosion'],
  キック: ['踢擊', 'Kick'],
  はっけい: ['發勁', 'Force Palm'],
  はどうナックル: ['波導拳', 'Aura Knuckle'],
  まわしげり: ['迴旋踢', 'Rolling Kick'],
  オーラづき: ['波導突刺', 'Aura Thrust'],
  はどうだん: ['波導彈', 'Aura Sphere'],
}

export function pokemonName(id, nameJa, locale) {
  if (locale === 'ja') return nameJa
  return POKEMON[id]?.[locale] ?? POKEMON[id]?.['zh-TW'] ?? nameJa
}

export function moveName(nameJa, locale) {
  if (locale === 'ja') return nameJa
  const names = MOVES[nameJa]
  if (!names) return nameJa
  return locale === 'en' ? names[1] : names[0]
}
