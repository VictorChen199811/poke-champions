// In singles a second attacker only gets a turn after its predecessor
// faints. Carry chip and count actual losses, not the number on the bench.
const damage = (attack, hp) => Math.min(hp - Number(hp === 100 && !!attack?.endured), attack?.avgPct ?? 0)

export function finishMargin(party, foes, matrix, winsTie) {
  let ours = 0, theirs = 0, hp = 100, target = 100
  let ownEntry = true, foeEntry = true
  for (let turn = 0; turn < 3 && ours < party.length && theirs < foes.length; turn++) {
    const row = party[ours]
    const duel = matrix.get(row)[ours][foes[theirs]]
    const { attack, threat, first } = duel
    if (attack?.opener && ownEntry) target -= damage(attack.opener, target)
    else if (threat?.opener && foeEntry) hp -= damage(threat.opener, hp)
    else {
      if (first > 0.5 || (first === 0.5 && winsTie)) {
        target -= damage(attack, target)
        if (target > 0) hp -= damage(threat, hp)
      } else {
        hp -= damage(threat, hp)
        if (hp > 0) target -= damage(attack, target)
      }
    }
    ownEntry = hp <= 0
    foeEntry = target <= 0
    if (ownEntry) { ours++; hp = 100 }
    if (foeEntry) { theirs++; target = 100 }
  }
  return theirs - ours
}

// Compare every possible ordering of three distinct opponents. Precompute
// the damage tables once. Neither the input slot order nor the tie goes
// exclusively to one side.
export function singlesFinish(rows, opponents, duel) {
  if (opponents.length < 3) return null
  const matrix = new Map(rows.map(row => {
    const base = opponents.map(foe => duel(row, foe, 0))
    return [row, [base, ...[1, 2].map(n => row.reserve ? opponents.map(foe => duel(row, foe, n)) : base)]]
  }))
  const orders = []
  for (const i of opponents.keys()) for (const j of opponents.keys()) for (const k of opponents.keys()) {
    if (i !== j && i !== k && j !== k) orders.push([i, j, k])
  }
  const opening = row => matrix.get(row)[0].reduce((sum,d) => sum + d.score, 0)
  const value = option => {
    const party = [...option.leads, ...reserveOrder(option)]
    let total = 0
    for (const order of orders) {
      total += finishMargin(party, order, matrix, true) + finishMargin(party, order, matrix, false)
    }
    return total
  }
  return (first, options) => {
    const lead = first.leads[0]
    let best = first, score = value(first)
    for (const option of options) {
      const next = option.leads[0]
      if (next.reserve?.gain > 0 || next.average < lead.average || opening(next) < opening(lead)) continue
      // Keep the coverage pass's reserve choices when the opener is
      // unchanged and it already has a scaling finisher available.
      if (next === lead && first.combo.some(r => r.reserve?.gain > 0)) continue
      if (next !== lead && opening(next) === opening(lead)) continue
      if (first.combo.some(r => r.reserve?.gain > 0 && !option.combo.includes(r))) continue
      const gain = value(option)
      if (gain > score) { best = option; score = gain }
    }
    return best
  }
}

export const reserveOrder = option => option.back ?? option.combo.filter(r => !option.leads.includes(r))
  .sort((a, b) => b.average - a.average)
