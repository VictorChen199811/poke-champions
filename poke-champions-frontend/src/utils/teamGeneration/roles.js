import { attackType } from '../battleRules'
import { HITS_ALLY, legalLineup, slugOf, WEATHER_SETTERS } from '../battleMatchup'

const ROLE_MOVES = {
  speed: ['tailwind', 'trick-room', 'icy-wind', 'electroweb', 'thunder-wave'],
  cover: ['fake-out', 'follow-me', 'rage-powder', 'wide-guard', 'quick-guard'],
  disrupt: ['taunt', 'encore', 'disable', 'spore', 'will-o-wisp', 'fake-out', 'haze', 'yawn'],
  setup: ['swords-dance', 'nasty-plot', 'dragon-dance', 'quiver-dance', 'calm-mind', 'iron-defense', 'belly-drum', 'shell-smash'],
  pivot: ['u-turn', 'flip-turn', 'volt-switch', 'parting-shot', 'chilly-reception', 'teleport'],
  sustain: ['recover', 'roost', 'slack-off', 'soft-boiled', 'synthesis', 'moonlight', 'wish', 'rest'],
}
export const FIELD_MOVES = {
  tailwind: 'tailwind', 'trick-room': 'trick-room', 'sunny-day': 'sun',
  'rain-dance': 'rain', sandstorm: 'sand', snowscape: 'snow', 'chilly-reception': 'snow',
}
const WEATHER_ABILITIES = {
  sun: ['chlorophyll', 'solar-power'], rain: ['swift-swim', 'rain-dish', 'dry-skin'],
  sand: ['sand-rush', 'sand-force', 'sand-veil'], snow: ['slush-rush', 'ice-body', 'snow-cloak'],
}

export function identifyRoles(member) {
  const moves = member.moves.filter(Boolean)
  const names = new Set(moves.map(slugOf))
  const roles = new Set()
  for (const move of moves) {
    const category = String(move.category || move.damageClass).toLowerCase()
    if (attackType(move) && ['physical', 'special'].includes(category)) roles.add(category)
  }
  for (const [role, list] of Object.entries(ROLE_MOVES)) {
    if (list.some(name => names.has(name))) roles.add(role)
  }
  const ability = slugOf(member.ability)
  if (ability === 'intimidate') roles.add('disrupt')
  const { hp = 0, defense = 0, specialDefense = 0 } = member.statPoints ?? {}
  if (roles.has('sustain') || hp + defense + specialDefense >= 48) roles.add('bulk')
  const fields = new Set([...names].map(name => FIELD_MOVES[name]).filter(Boolean))
  if (WEATHER_SETTERS[ability]) fields.add(WEATHER_SETTERS[ability])
  return { roles: [...roles].sort(), fields: [...fields].sort() }
}

export function benefits(field, fighter) {
  if (field === 'tailwind') return fighter.moves.length > 0
  // A slow attacker is a possible recipient. Actual move order is scored
  // separately against the frozen opponent sample, never inferred from this tag.
  if (field === 'trick-room') return fighter.moves.length > 0 && fighter.speed <= 100
  if (WEATHER_ABILITIES[field]?.includes(fighter.ability)) return true
  if (field === 'snow') return fighter.types.includes('ice')
  if (field === 'sand') return fighter.types.includes('rock')
  const boosted = field === 'sun' ? 'fire' : 'water'
  return fighter.moves.some(m => attackType(m) === boosted)
}

// A legal six with at most two Megas always has enough reserves to extend
// any legal pair to a three/four-member selection.
export function teamLinks(members, fighters, doubles) {
  const tags = members.map(identifyRoles)
  const links = []
  const clashes = []
  for (const [i, setter] of fighters.entries()) {
    for (const [j, ally] of fighters.entries()) {
      if (i === j || !legalLineup([setter, ally])) continue
      for (const field of tags[i].fields) {
        if (benefits(field, ally)) links.push({ from: i, to: j, kind: field })
      }
      if (tags[i].roles.includes('pivot') && Object.keys(members[i].defense).some(type =>
        members[i].defense[type] > 1 && members[j].defense[type] < 1)) {
        links.push({ from: i, to: j, kind: 'pivot' })
      }
      if (!doubles) continue
      if (tags[i].roles.includes('cover') && (tags[j].fields.length || tags[j].roles.includes('setup'))) {
        links.push({ from: i, to: j, kind: 'cover' })
      }
      for (const move of setter.moves.filter(m => HITS_ALLY.has(slugOf(m)))) {
        const effect = members[j].defense[attackType(move)]
        const pair = { from: i, to: j, kind: slugOf(move) }
        if (effect === 0 || ally.ability === 'telepathy') links.push(pair)
        else if (effect >= 1) clashes.push(pair)
      }
    }
  }
  return { tags, links, clashes }
}
