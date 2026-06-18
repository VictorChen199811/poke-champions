import { rosterClient } from './client'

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
]

function applyPokemonListOverrides(list) {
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

export const pokemonRosterApi = {
  getPokemonList: () =>
    rosterClient.get('/pokemon').then((res) => ({
      ...res,
      data: applyPokemonListOverrides(res.data),
    })),
  getMegaPokemon: () => rosterClient.get('/pokemon/mega'),
  getPokemonTypes: (apiName) => rosterClient.get(`/pokemon/${apiName}/types`),
  getPokemonMatchup: (apiName) => rosterClient.get(`/pokemon/${apiName}/matchup`),
  getPokemonMoves: (apiName) => rosterClient.get(`/pokemon/${apiName}/moves`),
  getPokemonAbilities: (apiName) => rosterClient.get(`/pokemon/${apiName}/abilities`),
  getNameMapping: () => rosterClient.get('/name-mapping'),
}
