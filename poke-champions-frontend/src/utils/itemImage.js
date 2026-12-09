import { moveNameToSlug } from './moveCatalog'

const ITEM_SPRITE_BASE =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items'

const DAMAGE_CALC_ITEM_SPRITES = {
  lifeOrb: 'life-orb',
  choiceBand: 'choice-band',
  choiceSpecs: 'choice-specs',
  expertBelt: 'expert-belt',
  assaultVest: 'assault-vest',
  eviolite: 'eviolite',
}

export function resolveItemSpriteSlug(itemOrSlug) {
  if (!itemOrSlug) return null

  if (typeof itemOrSlug === 'string') {
    const value = itemOrSlug.trim()
    if (!value || value.toUpperCase() === 'NONE') return null
    return moveNameToSlug(value)
  }

  const name = String(itemOrSlug.name || '').trim()
  if (name) return name.toLowerCase()

  const displayName = String(itemOrSlug.displayName || '').trim()
  return displayName ? moveNameToSlug(displayName) : null
}

export function getItemImageUrl(itemOrSlug) {
  const slug = resolveItemSpriteSlug(itemOrSlug)
  return slug ? `${ITEM_SPRITE_BASE}/${slug}.png` : null
}

export function getItemImageUrls(itemOrSlug) {
  const slug = resolveItemSpriteSlug(itemOrSlug)
  if (!slug) return []
  return [
    `${ITEM_SPRITE_BASE}/${slug}.png`,
    `${ITEM_SPRITE_BASE}/gen9/${slug}.png`,
  ]
}

export function getDamageCalcItemSpriteSlug(itemId) {
  if (DAMAGE_CALC_ITEM_SPRITES[itemId]) return DAMAGE_CALC_ITEM_SPRITES[itemId]
  // 半減果、屬性強化道具的 id 本身就是道具 slug（如 occa-berry、charcoal）
  return typeof itemId === 'string' && /^[a-z]+(-[a-z]+)*$/.test(itemId) ? itemId : null
}
