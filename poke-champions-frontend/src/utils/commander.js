// Commander requires the actual ability, not just two species on the roster.
export const isCommander = fighter => fighter.ability === 'commander' && !fighter.isMega &&
  /^tatsugiri(?:-|$)/.test(fighter.pokemon?.apiName)
export const isHost = fighter => fighter.pokemon?.apiName === 'dondozo'

export function commanderSlots(team, hp) {
  const hidden = new Set()
  for (const i of [0, 1, 2, 3]) {
    const host = i ^ 1
    if (!hp[i] || !hp[host] || !isCommander(team[i].fighter) || !isHost(team[host].fighter)) continue
    hidden.add(i)
  }
  return hidden
}

export function boostHost(ranks) {
  for (const stat of ['physical', 'special', 'defense', 'specialDefense', 'speed']) {
    ranks[stat] = Math.min(6, (ranks[stat] ?? 0) + 2)
  }
}
