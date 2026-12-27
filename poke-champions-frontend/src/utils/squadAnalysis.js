import { checkDuel, tally } from './checkupBattle'
import { buildPlans, combinations, legalLineup, MAX_TURNS, slugOf } from './battleMatchup'
import { speciesKey } from './teamCheckup'

// Only fill free slots at the user's request. Preserve revealed moves and
// distinguish inferred moves in both the build and the selected attack.
export function withSuggestedMoves(member, popular) {
  const moves = (member.moves || []).filter(Boolean)
  const known = new Set(moves.map(slugOf))
  const count = moves.length
  for (const move of popular) {
    if (moves.length >= 4) break
    const slug = slugOf(move)
    if (!slug || known.has(slug)) continue
    known.add(slug)
    moves.push({ ...move, suggested:true })
  }
  return count === moves.length ? member : { ...member, moves, source:'suggested' }
}

// Damage is a fraction of the target's HP. Separate potential pressure from
// the chance to KO, in particular when a Sash/Sturdy stops a lethal hit.
function pressure(hit) {
  const { min, max, hp } = hit.result
  return 0.6 * Math.min(1,(min + max) / (2 * hp)) + 0.4 * hit.chance
}

export function ratePair(duel) {
  if (!duel?.attack || !duel.incoming) return { duel, verdict:'unknown', score:null }
  const { attack, incoming, order } = duel
  const out = pressure(attack), danger = pressure(incoming)
  const first = (order + 1) / 2
  const wins = attack.chance === 1 && (order > 0 || duel.survives)
  const loses = incoming.chance === 1 && (order < 0 || !attack.chance)
  const edge = out - danger + 0.15 * order * Math.max(out,danger)
  const score = wins ? 1 : loses ? -1 : Math.max(-0.9,Math.min(0.9,edge))
  const verdict = wins ? 'great' : loses ? 'awful' : score > 0.12 ? 'good' : score < -0.12 ? 'bad' : 'even'
  // The advisor's aggressive and safe styles use inverse pressure and durability.
  // These are weights for ranking, not a prediction of turns until a KO.
  const weight = value => ({ turns:1 / Math.max(1 / MAX_TURNS,value) })
  return { duel, verdict, score, first, attack:weight(out), threat:weight(danger) }
}

export function analyzeColumn(own, foe, mode, rule) {
  const cells = own.map((profile,index) => ({
    index, ...ratePair(checkDuel(profile,foe,mode,rule)),
  }))
  const known = cells.filter(c => c.score !== null).sort((a,b) => b.score - a.score)
  return { cells, foe, best:known[0], stats:tally(cells.map(c => c.duel)) }
}

export function topSix(entries) {
  const seen = new Set()
  return entries.filter(entry => {
    const key = speciesKey(entry.pokemon)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0,6)
}

// Reuse the advisor's combination search, distinct strategies, lead selection
// and friendly-fire checks with the exact same rolls shown in the grid.
export function squadPlans(own, columns, mode, pinned = []) {
  const doubles = mode === 'double'
  const count = doubles ? 4 : 3
  const valid = columns.filter(c => c.best)
  if (!valid.length) return []
  const rows = own.flatMap((profile,index) => {
    const duels = valid.map(c => c.cells[index])
    if (!profile || duels.some(d => d.score === null)) return []
    return [{
      index, duels, fighter:profile.fighter, member:profile.member, supported:{}, covers:[],
      average:duels.reduce((s,d) => s + d.score,0) / duels.length,
      bad:duels.filter(d => d.score < -0.12).length,
    }]
  })
  // The first two slots are the leads. Optionally lock both reserves too.
  if (doubles && pinned.length && (![2,4].includes(pinned.length) || new Set(pinned).size!==pinned.length)) return []
  const fixedLeads = doubles ? pinned.slice(0,2).map(i => rows.find(r => r.index === i)) : []
  if (fixedLeads.length && (fixedLeads.length !== 2 || new Set(fixedLeads).size !== 2 || fixedLeads.some(r => !r))) return []
  const legal = combinations(rows,count).filter(combo => {
    if (doubles && !pinned.every(i => combo.some(row => row.index===i))) return false
    return legalLineup(combo.map(r => r.fighter))
  })
  return buildPlans(legal,{ rows, opponents:valid, leadCount:doubles ? 2 : 1, doubles, fixedLeads })
}
