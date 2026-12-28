/**
 * API slug -> Pokemon Showdown 物種名稱對照。
 * 目標是讓匯出的 showdown.txt 可直接貼到 pokemonshowdown.com 匯入。
 */

/**
 * 需要精準拼字的特殊物種（含標點）。
 */
export const SHOWDOWN_SPECIES_OVERRIDES = {
  'ho-oh': 'Ho-Oh',
  'mr-mime': 'Mr. Mime',
  'mr-mime-galar': 'Mr. Mime-Galar',
  'mime-jr': 'Mime Jr.',
  'mr-rime': 'Mr. Rime',
  'type-null': 'Type: Null',
  'porygon-z': 'Porygon-Z',
  'jangmo-o': 'Jangmo-o',
  'hakamo-o': 'Hakamo-o',
  'kommo-o': 'Kommo-o',
  // PokeAPI 使用 *-breed，Showdown 使用精簡後綴
  'tauros-paldea-combat-breed': 'Tauros-Paldea-Combat',
  'tauros-paldea-blaze-breed': 'Tauros-Paldea-Blaze',
  'tauros-paldea-aqua-breed': 'Tauros-Paldea-Aqua',
  // 預設形態：本站 apiName 帶形態名，Showdown 只寫種族名；雌性寫成 -F
  'basculegion-male': 'Basculegion',
  'basculegion-female': 'Basculegion-F',
  'meowstic-male': 'Meowstic',
  'meowstic-female': 'Meowstic-F',
  'indeedee-male': 'Indeedee',
  'indeedee-female': 'Indeedee-F',
  'pyroar-male': 'Pyroar',
  'aegislash-shield': 'Aegislash',
  'gourgeist-average': 'Gourgeist',
  'lycanroc-midday': 'Lycanroc',
  'mimikyu-disguised': 'Mimikyu',
  'morpeko-full-belly': 'Morpeko',
  'palafin-zero': 'Palafin',
  'tatsugiri-curly': 'Tatsugiri',
  'toxtricity-amped': 'Toxtricity',
  // Showdown 的 Maushold 是三隻家庭，四隻家庭要加 -Four
  'maushold-family-of-three': 'Maushold',
  'maushold-family-of-four': 'Maushold-Four',
  'greninja-battle-bond': 'Greninja-Bond',
  'squawkabilly-green-plumage': 'Squawkabilly',
  'squawkabilly-blue-plumage': 'Squawkabilly-Blue',
  'squawkabilly-yellow-plumage': 'Squawkabilly-Yellow',
  'squawkabilly-white-plumage': 'Squawkabilly-White',
}

/**
 * 匯入專用：Showdown 有、但本站名冊沒有單獨收錄的形態 → 能力與特性相同的 apiName。
 * 怒鸚哥的名冊只有綠羽毛與黃羽毛：藍同綠（隱藏特性毅力）、白同黃（隱藏特性強行）。
 */
export const SHOWDOWN_IMPORT_FALLBACKS = {
  'Squawkabilly-Blue': 'squawkabilly-green-plumage',
  'Squawkabilly-White': 'squawkabilly-yellow-plumage',
}

/**
 * 匯入專用：形態只有外觀不同的物種。Showdown 會寫成 Vivillon-Fancy、Florges-Blue 等，
 * 本站名冊只有一筆，匯入時去掉後綴。能力不同的形態（例：地區形態）不可列入。
 */
export const COSMETIC_FORM_SPECIES = [
  'Vivillon',
  'Florges',
  'Furfrou',
  'Alcremie',
  'Polteageist',
  'Sinistcha',
]

/**
 * Pokemon Showdown 官方可識別的 Mega slug（含 X / Y）。
 * 若 apiName 是 *-mega 但不在此表，表示是 Champions 自訂 Mega，
 * 會在匯出時自動回退為基礎物種，避免 Showdown 匯入失敗。
 */
export const OFFICIAL_SHOWDOWN_MEGA_API_NAMES = new Set([
  'venusaur-mega',
  'charizard-mega-x',
  'charizard-mega-y',
  'blastoise-mega',
  'beedrill-mega',
  'pidgeot-mega',
  'alakazam-mega',
  'slowbro-mega',
  'gengar-mega',
  'kangaskhan-mega',
  'pinsir-mega',
  'gyarados-mega',
  'aerodactyl-mega',
  'mewtwo-mega-x',
  'mewtwo-mega-y',
  'ampharos-mega',
  'steelix-mega',
  'scizor-mega',
  'heracross-mega',
  'houndoom-mega',
  'tyranitar-mega',
  'sceptile-mega',
  'blaziken-mega',
  'swampert-mega',
  'gardevoir-mega',
  'sableye-mega',
  'mawile-mega',
  'aggron-mega',
  'medicham-mega',
  'manectric-mega',
  'sharpedo-mega',
  'camerupt-mega',
  'altaria-mega',
  'banette-mega',
  'absol-mega',
  'glalie-mega',
  'salamence-mega',
  'metagross-mega',
  'latias-mega',
  'latios-mega',
  'rayquaza-mega',
  'lopunny-mega',
  'garchomp-mega',
  'lucario-mega',
  'abomasnow-mega',
  'gallade-mega',
  'audino-mega',
  'diancie-mega',
])
