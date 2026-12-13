/**
 * 名冊 API 回傳後在前端補上的修正與補充資料。
 * 獨立成不依賴瀏覽器的模組：瀏覽器端（src/api/pokemonRoster.js）和建置時的詳情頁預渲染（scripts/seoBuild.mjs）共用，
 * 兩邊算出的種族值排名才會一致。
 */
const POKEMON_LIST_OVERRIDES = {
  'floette-eternal': {
    hp: 74,
    attack: 65,
    defense: 67,
    specialAttack: 125,
    specialDefense: 128,
    speed: 92,
    statsSynced: true,
  },
}

/**
 * 若後端 DB 尚未補齊某些特殊型態，前端以此靜態資料兜底，
 * 確保名稱 i18n 與詳情頁路由可正常運作。
 */
const POKEMON_LIST_FALLBACKS = [
  {
    apiName: 'floette-eternal',
    formId: '0670-005',
    nationalDexNumber: 670,
    displayName: 'Floette (Eternal Flower)',
    chineseName: '永恆之花花葉蒂',
    japaneseName: 'えいえんのはなフラエッテ',
    isMega: false,
    hp: 74,
    attack: 65,
    defense: 67,
    specialAttack: 125,
    specialDefense: 128,
    speed: 92,
    statsSynced: true,
  },
  // 堅盾劍怪刀刃形態：官方名冊只收錄盾牌形態，但傷害計算需要刀刃形態種族值
  {
    apiName: 'aegislash-blade',
    formId: '0681-001',
    nationalDexNumber: 681,
    displayName: 'Aegislash (Blade Forme)',
    chineseName: '堅盾劍怪（刀刃形態）',
    japaneseName: 'ギルガルド（ブレードフォルム）',
    isMega: false,
    mega: false,
    types: ['steel', 'ghost'],
    hp: 60,
    attack: 140,
    defense: 50,
    specialAttack: 140,
    specialDefense: 50,
    speed: 60,
    statsSynced: true,
  },
]

export function applyPokemonListOverrides(list) {
  if (!Array.isArray(list)) return list
  const existingApiNames = new Set(list.map((p) => String(p?.apiName || '').toLowerCase()))
  const injected = POKEMON_LIST_FALLBACKS.filter(
    (fb) => !existingApiNames.has(fb.apiName.toLowerCase()),
  )
  const merged = [...list, ...injected]
  return merged.map((pokemon) => {
    const apiName = String(pokemon?.apiName || '')
    const override = POKEMON_LIST_OVERRIDES[apiName]
    if (!override) return pokemon
    return { ...pokemon, ...override }
  })
}

