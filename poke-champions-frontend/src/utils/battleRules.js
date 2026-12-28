/**
 * 共用對戰規則：Mega 石換型態、招式是否造成傷害、特性對防禦相性的修正。
 * 組隊建構器、隊伍總覽、對戰建議、圖鑑詳細頁共用，避免各頁各寫一份而結果不一致。
 */
import { ALL_TYPES, getDefenseMultipliers } from '../composables/useTeamStore'
import { isStatusLikeMove } from './damageCalc'

export function normalizeAlphaNumLower(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

/* ═══ 招式 ═══ */

/** 會造成傷害的招式（排除變化招、威力缺漏的招式） */
export function isDamagingMove(move) {
  return Boolean(move) && !isStatusLikeMove(move)
}

/**
 * 明確標示為變化招的招式。資料不完整（例如只有招式名稱、沒有分類）時回傳 false，
 * 讓呼叫端保留該招式，不要因為缺資料就整招丟掉。
 */
export function isKnownStatusMove(move) {
  if (!move) return false
  const cat = String(move.category || move.damageClass || '').toUpperCase()
  if (cat === 'STATUS') return true
  if (cat === 'PHYSICAL' || cat === 'SPECIAL') return false
  const pw = Number(move.power)
  return move.power != null && move.power !== '' && Number.isFinite(pw) && pw < 1
}

// 名冊招式使用 type.name，舊版隊伍快照則可能只存 typeName 或字串。
export function attackType(move) {
  if (!move || isKnownStatusMove(move)) return ''
  const name = String(move.type?.name || move.typeName || move.type || '').toLowerCase()
  return ALL_TYPES.includes(name) ? name : ''
}

/* ═══ 屬性 ═══ */

export function resolveTypesFromPayload(payload) {
  if (!payload) return []
  const arr = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.typesInfo)
      ? payload.typesInfo
      : Array.isArray(payload.types)
        ? payload.types
        : []
  return arr
    .map((x) => String(x?.type || x?.name || x || '').toLowerCase())
    .filter(Boolean)
}

/* ═══ Mega 進化 ═══ */

export function isMegaPokemon(pokemon) {
  return Boolean(pokemon?.isMega || pokemon?.mega)
}

const MEGA_STONE_PREFIX_OVERRIDES = {
  blastoisinite: 'blastoise',
  dragoninite: 'dragonite',
  heracronite: 'heracross',
  sablenite: 'sableye',
  scraftinite: 'scrafty',
}

export function scoreStonePrefixToBase(prefix, base) {
  if (!prefix || !base) return -1
  if (prefix === base) return 10000 + base.length
  if (base.startsWith(prefix)) return 5000 + prefix.length * 100 + (base.length - prefix.length)
  if (prefix.startsWith(base)) return 2000 + base.length
  if (
    prefix.length === base.length &&
    prefix.length >= 4 &&
    prefix.slice(0, prefix.length - 1) === base.slice(0, base.length - 1)
  ) {
    return 1500 + base.length
  }
  return -1
}

export function parseMegaStoneInfo(item) {
  if (!item) return null
  const candidates = [item.name, item.displayName, item.chineseName, item.japaneseName]
  for (const raw of candidates) {
    const compact = normalizeAlphaNumLower(raw)
    if (!compact) continue
    const override = MEGA_STONE_PREFIX_OVERRIDES[compact]
    if (override) return { prefix: override, variant: '' }
    const hit = compact.match(/^([a-z0-9]+?)ite([xyz])?$/)
    if (!hit) continue
    return { prefix: hit[1] || '', variant: hit[2] || '' }
  }
  return null
}

/** 進化石與原型的配對不依賴非同步載入的 Mega 名冊。 */
export function matchingMegaStone(member) {
  const stone = parseMegaStoneInfo(member?.heldItem)
  if (!stone?.prefix) return null
  const base = normalizeAlphaNumLower(member?.pokemon?.apiName)
  return scoreStonePrefixToBase(stone.prefix, base) >= 0 ? stone : null
}

/** 依全國圖鑑編號把名冊裡的 Mega 型態分組 */
export function buildMegaCandidatesByDex(allPokemon) {
  const map = new Map()
  for (const p of allPokemon || []) {
    if (!p || !isMegaPokemon(p)) continue
    const dex = Number(p.nationalDexNumber)
    if (!Number.isFinite(dex)) continue
    const list = map.get(dex) || []
    list.push(p)
    map.set(dex, list)
  }
  return map
}

/**
 * 成員持有對應的 Mega 石時回傳 Mega 型態，否則回傳原本的寶可夢。
 * @param {{ pokemon?: object, heldItem?: object }} member
 * @param {Map<number, object[]>} megaByDex buildMegaCandidatesByDex() 的結果
 */
export function resolveEffectivePokemon(member, megaByDex) {
  const base = member?.pokemon
  if (!base) return null
  if (isMegaPokemon(base)) return base
  const stone = matchingMegaStone(member)
  if (!stone) return base
  const dex = Number(base.nationalDexNumber)
  const candidates = Number.isFinite(dex) ? (megaByDex?.get(dex) || []) : []
  if (!candidates.length) return base

  const api = (p) => String(p.apiName || '').toLowerCase()
  if (stone.variant) {
    const exact = candidates.find(p => api(p).endsWith('-mega-' + stone.variant))
    if (exact) return exact
    if (stone.variant === 'z') return base
  }
  const regular = candidates.find(p => api(p).endsWith('-mega'))
  if (regular) return regular
  return candidates.length === 1 && !api(candidates[0]).endsWith('-mega-z') ? candidates[0] : base
}

/* ═══ 特性對防禦相性的修正 ═══ */

/**
 * 會改變「受到某屬性攻擊時倍率」的特性（以正規化後的英文名為 key）。
 * 只收錄單純改變屬性倍率的特性；像毛茸茸（接觸減半、火 ×2）等條件式效果不列入。
 */
export const ABILITY_DEFENSE_MODIFIERS = {
  levitate: { ground: 0 },
  eartheater: { ground: 0 },
  flashfire: { fire: 0 },
  wellbakedbody: { fire: 0 },
  waterabsorb: { water: 0 },
  stormdrain: { water: 0 },
  dryskin: { water: 0, fire: 1.25 },
  voltabsorb: { electric: 0 },
  lightningrod: { electric: 0 },
  motordrive: { electric: 0 },
  sapsipper: { grass: 0 },
  thickfat: { fire: 0.5, ice: 0.5 },
  heatproof: { fire: 0.5 },
  waterbubble: { fire: 0.5 },
  purifyingsalt: { ghost: 0.5 },
}

/** 特性物件或名稱 → 正規化 key（例：{ name: 'Water Absorb' } → 'waterabsorb'） */
export function abilityKey(ability) {
  if (!ability) return ''
  const raw = typeof ability === 'string' ? ability : (ability.name || ability.apiName || ability.displayName || '')
  return normalizeAlphaNumLower(raw)
}

export function abilityDefenseModifier(ability) {
  return ABILITY_DEFENSE_MODIFIERS[abilityKey(ability)] || null
}

/** 18 屬性的防禦倍率，已計入特性 */
export function defenseMultipliers(types, ability = null) {
  const list = (types || []).map((x) => String(x).toLowerCase()).filter(Boolean)
  const map = getDefenseMultipliers(list.length ? list : ['normal'])
  const mod = abilityDefenseModifier(ability)
  if (mod) {
    for (const [type, mult] of Object.entries(mod)) {
      if (type in map) map[type] *= mult
    }
  }
  return map
}

/** 倍率 → 後端 TypeMatchupService 的分組 key */
export function matchupBucket(mult) {
  if (mult === 0) return 'immunities'
  if (mult >= 4) return 'quadWeaknesses'
  if (mult >= 2) return 'weaknesses'
  if (mult <= 0.25) return 'quadResistances'
  if (mult < 1) return 'resistances'
  return 'neutral'
}

/**
 * 把 multiplier map 分組成和後端 DefensiveProfile 相同的形狀。
 * @param {Record<string, number>} multMap
 * @param {Set<string>} [changedTypes] 被特性改變倍率的屬性（項目會帶 byAbility: true）
 */
export function groupDefenseMultipliers(multMap, changedTypes = new Set()) {
  const out = { immunities: [], quadWeaknesses: [], weaknesses: [], neutral: [], resistances: [], quadResistances: [] }
  for (const type of ALL_TYPES) {
    const multiplier = multMap[type] ?? 1
    out[matchupBucket(multiplier)].push({ type, multiplier, byAbility: changedTypes.has(type) })
  }
  return out
}

/**
 * 對後端回傳的防禦相性（只看屬性）套用特性修正。
 * @returns 同形狀的 profile；沒有可套用的特性時原樣回傳
 */
export function applyAbilityToMatchupProfile(profile, ability) {
  const mod = abilityDefenseModifier(ability)
  if (!profile || !mod) return profile
  const multMap = {}
  for (const key of ['immunities', 'quadWeaknesses', 'weaknesses', 'neutral', 'resistances', 'quadResistances']) {
    for (const item of profile[key] || []) {
      const type = String(item.type || '').toLowerCase()
      if (type) multMap[type] = Number(item.multiplier ?? 1)
    }
  }
  const changed = new Set()
  for (const [type, mult] of Object.entries(mod)) {
    if (type in multMap) {
      multMap[type] *= mult
      changed.add(type)
    }
  }
  return { ...profile, ...groupDefenseMultipliers(multMap, changed) }
}
