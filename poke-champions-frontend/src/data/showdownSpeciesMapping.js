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
}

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
