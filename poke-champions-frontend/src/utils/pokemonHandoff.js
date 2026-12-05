/**
 * 工具互通：把一隻寶可夢帶到其他工具時使用的網址參數。
 * 各工具頁在名冊載入後讀取對應的 query，找不到就忽略。
 */
export const HANDOFF_ACTIONS = [
  { id: 'addToTeam', icon: 'group_add', path: '/team-builder', param: 'add' },
  { id: 'attack', icon: 'swords', path: '/damage-calc', param: 'attacker' },
  { id: 'defend', icon: 'shield', path: '/damage-calc', param: 'defender' },
  { id: 'speed', icon: 'speed', path: '/speed-compare', param: 'foe' },
]

/** 取出 query 中的單一字串值（同名參數重複時取第一個） */
export function queryString(value) {
  const v = Array.isArray(value) ? value[0] : value
  return typeof v === 'string' ? v.trim() : ''
}

/** 依 apiName 找名冊中的寶可夢（不分大小寫） */
export function findPokemonByApiName(list, apiName) {
  const key = String(apiName || '').toLowerCase()
  if (!key || !Array.isArray(list)) return null
  return list.find((p) => String(p?.apiName || '').toLowerCase() === key) || null
}

/** 組隊只收一般形態：超級進化形態改用同圖鑑編號的一般形態 */
export function resolveBaseForm(list, pokemon) {
  if (!pokemon || !(pokemon.mega || pokemon.isMega)) return pokemon
  const dex = Number(pokemon.nationalDexNumber)
  return (
    (Array.isArray(list) ? list : []).find(
      (p) => Number(p.nationalDexNumber) === dex && !p.mega && !p.isMega,
    ) || pokemon
  )
}
