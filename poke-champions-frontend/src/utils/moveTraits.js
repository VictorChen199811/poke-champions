/**
 * 招式的「代價」與特殊計算分類，傷害計算頁的出招推薦與選出推薦的對位表共用。
 */
import { MOVE_SELF_DROPS, moveFlagsOf } from '../data/moveFlags.js'

/** 後端沒有威力、但可以計算的招式（固定傷害、依體重或速度決定威力） */
export const FIXED_POWERLESS = ['seismic-toss', 'night-shade', 'super-fang', 'final-gambit', 'endeavor',
  'low-kick', 'grass-knot', 'heavy-slam', 'heat-crash', 'electro-ball', 'gyro-ball', 'eruption',
  'water-spout', 'flail', 'reversal', 'stored-power', 'power-trip', 'hard-press', 'rage-fist']

const SELF_FAINT_MOVES = ['explosion', 'self-destruct', 'misty-explosion', 'final-gambit', 'memento']
const RECHARGE_MOVES = ['hyper-beam', 'giga-impact', 'blast-burn', 'hydro-cannon', 'frenzy-plant', 'rock-wrecker',
  'roar-of-time', 'eternabeam', 'prismatic-laser', 'meteor-assault']
const CHARGE_MOVES = ['solar-beam', 'solar-blade', 'meteor-beam', 'electro-shot', 'sky-attack', 'skull-bash',
  'freeze-shock', 'ice-burn', 'razor-wind', 'dig', 'dive', 'fly', 'bounce', 'phantom-force', 'shadow-force']
const FIRST_TURN_MOVES = ['fake-out', 'first-impression']

/**
 * 招式的代價：major 在排序時視為多花一回合。
 * @param {string} slug
 * @param {{ weather?: string|null, ability?: string|null, item?: string|null }} [ctx] 攻擊方的特性、道具與場上天候
 */
export function moveDrawbacks(slug, { weather = null, ability = null, item = null } = {}) {
  const sun = weather === 'sun' || ability === 'mega-sol'
  const out = []
  if (SELF_FAINT_MOVES.includes(slug)) out.push({ key: 'selfFaint', major: true })
  if (RECHARGE_MOVES.includes(slug)) out.push({ key: 'recharge', major: true })
  const charged = (slug === 'solar-beam' || slug === 'solar-blade') ? sun
    : slug === 'electro-shot' ? weather === 'rain' : false
  if (CHARGE_MOVES.includes(slug) && !charged && item !== 'power-herb') out.push({ key: 'charge', major: true })
  if (FIRST_TURN_MOVES.includes(slug)) out.push({ key: 'firstTurn', major: true })
  if (MOVE_SELF_DROPS[slug]) out.push({ key: 'selfDrop', major: false })
  if (moveFlagsOf(slug).includes('r')) out.push({ key: 'recoil', major: false })
  return out
}
