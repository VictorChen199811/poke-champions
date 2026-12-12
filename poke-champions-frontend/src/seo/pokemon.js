/**
 * 寶可夢詳情頁的 SEO 內容：依實際資料產生標題、摘要、種族值排名與相關寶可夢。
 *
 * 和 src/seo/site.js 一樣不能 import Vue 或瀏覽器 API：瀏覽器端（PokemonDetailPage.vue）
 * 和建置時的預渲染（scripts/seoBuild.mjs）共用，兩邊產生的文字才會相同。
 *
 * 原則：沒有資料的項目就不寫。能力值未同步就不提種族值，沒有相性資料就不提弱點，沒有招式就不提招式。
 *
 * 文字範本放在翻譯檔的 seo.pokemon.*，變數用 %name% 這種寫法（不是 vue-i18n 的 {name}），
 * 這樣瀏覽器端的 vue-i18n 和建置端的簡易 t() 都會原樣回傳範本，再由 fill() 代入。
 */
import {
  ROBOTS_INDEX,
  alternateLinks,
  breadcrumbTrail,
  jsonLdFor,
  localeUrl,
} from './site.js'
import { withFormLabel } from '../data/pokemonFormLabels.js'

export const STAT_KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']

/** 把範本裡的 %key% 換成對應的值 */
export function fill(template, vars = {}) {
  return String(template).replace(/%(\w+)%/g, (whole, key) => (key in vars ? String(vars[key]) : whole))
}

/** 依語言取名稱（和 src/utils/localizedName.js 的規則相同） */
export function nameFor(item, locale) {
  if (!item) return ''
  if (locale === 'ja') return item.japaneseName || item.chineseName || item.displayName || ''
  if (locale === 'zh-TW') return item.chineseName || item.displayName || ''
  return item.displayName || item.chineseName || ''
}

/** 寶可夢的名稱：名冊的名稱再補上型態（メガ、地區型態等），避免不同型態的頁面同名 */
export function pokemonNameFor(pokemon, locale) {
  return withFormLabel(pokemon?.apiName, nameFor(pokemon, locale), locale) || String(pokemon?.apiName || '')
}

/** 依語言取說明文字（特性、招式） */
export function descriptionFor(item, locale) {
  if (!item) return ''
  if (locale === 'ja') return item.japaneseDescription || item.chineseDescription || item.description || ''
  if (locale === 'zh-TW') return item.chineseDescription || item.description || ''
  return item.description || item.chineseDescription || ''
}

/** 寶可夢的屬性代碼（['dragon', 'ground']） */
export function typeSlugs(pokemon) {
  if (Array.isArray(pokemon?.types) && pokemon.types.length) {
    return pokemon.types.map((t) => (typeof t === 'string' ? t : t?.name)).filter(Boolean)
  }
  const slots = Array.isArray(pokemon?.typeSlots) ? [...pokemon.typeSlots] : []
  return slots.sort((a, b) => (a.slot || 0) - (b.slot || 0)).map((s) => s?.type?.name).filter(Boolean)
}

export function hasStats(pokemon) {
  return Boolean(pokemon?.statsSynced) && STAT_KEYS.every((key) => Number.isFinite(Number(pokemon[key])))
}

export function baseStatTotal(pokemon) {
  return STAT_KEYS.reduce((sum, key) => sum + Number(pokemon[key] || 0), 0)
}

/** 同一隻寶可夢在名冊裡可能有多筆（不同 formId）：每個 apiName 只留一筆，和詳情頁的選法相同 */
export function uniqueByApiName(list) {
  const byName = new Map()
  for (const p of Array.isArray(list) ? list : []) {
    const name = String(p?.apiName || '')
    if (!name) continue
    const current = byName.get(name)
    if (!current || (String(p.formId || '').endsWith('-000') && !String(current.formId || '').endsWith('-000'))) {
      byName.set(name, p)
    }
  }
  return [...byName.values()]
}

/**
 * 某項數值在名冊中的排名（同分同名次，名次 = 比它高的數量 + 1）。
 * 只和能力值已同步的寶可夢比；自己沒有能力值時回傳 null。
 */
export function statRank(list, pokemon, valueOf) {
  if (!hasStats(pokemon)) return null
  const pool = uniqueByApiName(list).filter(hasStats)
  if (pool.length < 2) return null
  const value = valueOf(pokemon)
  return { value, rank: pool.filter((p) => valueOf(p) > value).length + 1, total: pool.length }
}

export function speedRank(list, pokemon) {
  return statRank(list, pokemon, (p) => Number(p.speed))
}

export function totalRank(list, pokemon) {
  return statRank(list, pokemon, baseStatTotal)
}

/**
 * 相關寶可夢：屬性組合完全相同的，以及速度種族值最接近的。
 * 回傳 { sameType: [...], nearSpeed: [...] }，各自最多 limit 隻，不含自己，兩組不重複。
 */
export function relatedPokemon(list, pokemon, limit = 6) {
  const pool = uniqueByApiName(list).filter((p) => p.apiName !== pokemon?.apiName)
  const key = (p) => [...typeSlugs(p)].sort().join('/')
  const ownTypes = key(pokemon)
  const bst = hasStats(pokemon) ? baseStatTotal(pokemon) : null
  const byName = (a, b) => String(a.apiName).localeCompare(String(b.apiName))

  const sameType = ownTypes
    ? pool
        .filter((p) => key(p) === ownTypes)
        // 能力值相近的排前面（比較對象比較有意義）；沒有能力值時照名稱排
        .sort((a, b) => {
          if (bst == null) return byName(a, b)
          const da = hasStats(a) ? Math.abs(baseStatTotal(a) - bst) : Infinity
          const db = hasStats(b) ? Math.abs(baseStatTotal(b) - bst) : Infinity
          return da - db || byName(a, b)
        })
        .slice(0, limit)
    : []

  const taken = new Set(sameType.map((p) => p.apiName))
  const nearSpeed = hasStats(pokemon)
    ? pool
        .filter((p) => hasStats(p) && !taken.has(p.apiName))
        .sort((a, b) => Math.abs(a.speed - pokemon.speed) - Math.abs(b.speed - pokemon.speed) || b.speed - a.speed || byName(a, b))
        .slice(0, limit)
    : []

  return { sameType, nearSpeed }
}

/** 弱點清單（4 倍在前），每筆 { type, multiplier } */
export function weaknessesOf(matchup) {
  const quad = Array.isArray(matchup?.quadWeaknesses) ? matchup.quadWeaknesses : []
  const double = Array.isArray(matchup?.weaknesses) ? matchup.weaknesses : []
  return [...quad, ...double].filter((w) => w?.type)
}

/**
 * 詳情頁的標題、h1 與摘要。
 * moves、abilities 是陣列，matchup 是 API 回傳的相性物件；任何一項沒有資料都可以傳 null／空陣列。
 */
export function pokemonSeoText({ pokemon, matchup = null, moves = [], abilities = [], locale, t }) {
  const k = (key) => t(`seo.pokemon.${key}`)
  const name = pokemonNameFor(pokemon, locale)
  const typeLabel = (slug) => t(`pokemon.types.${slug}`)
  const stats = hasStats(pokemon)
  const weak = weaknessesOf(matchup)
  const moveCount = Array.isArray(moves) ? moves.length : 0
  const abilityNames = (Array.isArray(abilities) ? abilities : []).map((a) => nameFor(a, locale)).filter(Boolean)

  const parts = [stats && k('partStats'), weak.length > 0 && k('partWeak'), moveCount > 0 && k('partMoves')].filter(Boolean)
  const joined = parts.join(k('partSep'))
  const title = parts.length ? fill(k('title'), { name, parts: joined }) : fill(k('titleFallback'), { name })
  const heading = parts.length ? fill(k('heading'), { name, parts: joined }) : name

  const types = typeSlugs(pokemon).map(typeLabel).join(k('listSep'))
  const sentences = [fill(types ? k('descIntro') : k('descIntroNoType'), { name, types })]
  if (stats) sentences.push(fill(k('descStats'), { bst: baseStatTotal(pokemon), speed: pokemon.speed }))
  if (weak.length) {
    const labels = weak.map((w) => (Number(w.multiplier) >= 4 ? fill(k('quad'), { type: typeLabel(w.type) }) : typeLabel(w.type)))
    sentences.push(fill(k('descWeak'), { weak: labels.join(k('listSep')) }))
  }
  if (abilityNames.length) sentences.push(fill(k('descAbilities'), { abilities: abilityNames.join(k('listSep')) }))
  if (moveCount) sentences.push(fill(k('descMoves'), { count: moveCount }))

  return { name, title, heading, description: sentences.join(locale === 'en' ? ' ' : '') }
}

/** 詳情頁在某個語言的完整 SEO 資料（形狀和 site.js 的 describeStaticPage 相同） */
export function describePokemonPage({ pokemon, matchup, moves, abilities, locale, t }) {
  const text = pokemonSeoText({ pokemon, matchup, moves, abilities, locale, t })
  const pagePath = `/pokemon/${encodeURIComponent(pokemon.apiName)}`
  const url = localeUrl(locale, pagePath)
  const trail = breadcrumbTrail({
    routeName: 'pokemon-detail',
    params: { apiName: pokemon.apiName },
    path: `/${locale}${pagePath}`,
    locale,
    t,
    label: text.name,
  })
  return {
    ...text,
    locale,
    path: `/${locale}${pagePath}`,
    url,
    robots: ROBOTS_INDEX,
    alternates: alternateLinks(pagePath),
    trail,
    jsonLd: jsonLdFor({ page: null, locale, t, trail, title: text.title, description: text.description, url }),
  }
}

/**
 * 把批次端點 GET /api/roster/pokemon/details 的回應展開成逐隻端點的形狀。
 * 批次回應把招式、特性的完整欄位放在字典裡，每隻寶可夢只列 slug 與關聯欄位：
 *   { moves: { slug: 招式 }, abilities: { slug: 特性 },
 *     pokemon: { apiName: { matchup, moves: [{ name, source, verified }], abilities: [{ name, slot, hidden }] } } }
 * 回傳 Map(apiName → { matchup, moves, abilities })；字典裡找不到的 slug 會略過。回應形狀不對時丟出錯誤。
 */
export function expandPokemonDetailsBatch(batch) {
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!isObject(batch) || !isObject(batch.pokemon)) throw new Error('批次回應缺少 pokemon')
  const moveDict = isObject(batch.moves) ? batch.moves : {}
  const abilityDict = isObject(batch.abilities) ? batch.abilities : {}
  const expand = (links, dict) =>
    (Array.isArray(links) ? links : [])
      .filter((link) => link && Object.hasOwn(dict, link.name))
      .map((link) => ({ ...dict[link.name], ...link }))

  const result = new Map()
  for (const [apiName, entry] of Object.entries(batch.pokemon)) {
    if (!isObject(entry)) continue
    result.set(apiName, {
      matchup: isObject(entry.matchup) ? entry.matchup : null,
      moves: expand(entry.moves, moveDict),
      abilities: expand(entry.abilities, abilityDict),
    })
  }
  return result
}
