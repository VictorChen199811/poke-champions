import { STAT_KEYS as SP_ORDER } from '../composables/useTeamStore'
export { SP_ORDER }
export const NB_ORDER = ['attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
export function encodeSide(box, extraKeys) {
  const o = {
    p: box.pokemon?.apiName,
    sp: SP_ORDER.map((k) => box.statPoints[k] || 0),
    n: NB_ORDER.map((k) => box.natureBoost[k] || 0),
    ab: box.ability, it: box.item, r: box.rank, st: box.status, hp: box.hpPct,
  }
  for (const k of extraKeys) o[k] = box[k]
  return o
}
export function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
