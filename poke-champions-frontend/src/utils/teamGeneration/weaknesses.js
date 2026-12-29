import { checkTeam, openingDefense } from '../teamCheckup'
import { analyzeColumn, ratePair } from '../squadAnalysis'
import { checkDuel, resolvedProfile } from '../duelAnalysis'

// A column represents a build, not just a species. The same Pokémon can use
// different sets on two reference teams. Preserve both in their original order.
export function healthBoard(members, foes, format, previous, slot) {
  const mode = format === 'singles' ? 'single' : 'double'
  const meta = previous?.meta ?? { leaders: foes.map(({ box }, index) => ({
    id: index, pokemon: box.pokemon, types: box.types,
    multipliers: openingDefense(box.types, box.ability, box.item),
  })) }
  const report = checkTeam(members, meta)
  const own = previous ? previous.own.slice() : members.map(resolvedProfile)
  if (previous) own[slot] = resolvedProfile(members[slot])
  const columns = foes.map((foe, j) => {
    // Only the edited row changes in the full-HP, one-on-one matrix.
    const cells = previous ? previous.columns[j].cells.slice() : analyzeColumn(own, foe, mode).cells
    if (previous) cells[slot] = { index: slot, ...ratePair(checkDuel(own[slot], foe, mode)) }
    const flags = cells.map(({ duel, verdict }, i) => ({
      speed: !!duel.attack && duel.order > 0,
      ko: duel.attack?.chance === 1,
      tank: duel.survives === true,
      advantage: verdict === 'great' || verdict === 'good',
      coverage: [...report.team[i].attacks].some(type => meta.leaders[j].multipliers[type] > 1),
    }))
    const count = key => flags.filter(row => row[key]).length
    return { foe: foe.box.pokemon.apiName, cells, flags, speed: count('speed'), ko: count('ko'),
      tank: count('tank'), advantage: count('advantage'), coverage: count('coverage') }
  })
  return { report, columns, meta, own }
}

export function targetValue(board, issue) {
  if (issue.type) {
    const row = board.report.defense.find(r => r.type === issue.type)
    return issue.kind === 'shared' ? row.weak : row.safe
  }
  return board.columns[issue.column][issue.kind]
}

// Give confirmed offensive threats more weight than a type chart alone.
// Keep only the most serious example of each problem before taking the top 3.
export function diagnose(board) {
  const risks = []
  for (const { type, weak, safe, quad, threats } of board.report.defense) {
    if (!weak || (safe && weak < 3)) continue
    risks.push({ kind: safe ? 'shared' : 'exposed', type, weak, safe,
      severity: (safe ? 0 : 6) + 2 * weak + quad + Math.min(3, threats.length) })
  }
  board.columns.forEach(({ cells, foe, speed, advantage, coverage, tank }, column) => {
    const lethal = cells.filter(c => c.duel.incoming?.chance === 1).length
    const known = cells.filter(c => c.score != null)
    const add = (kind, severity) => risks.push({ kind, column, foe, lethal, severity })
    if (!advantage && known.length === cells.length) add('advantage', 9 + lethal + Number(!speed))
    if (!speed && cells.every(c => c.duel.attack)) add('speed', 6 + lethal)
    if (!coverage && board.meta.leaders[column].types.length) add('coverage', 5 + lethal)
    if (lethal >= 3 && cells.every(c => c.duel.incoming)) add('tank', 5 + 2 * lethal - tank)
  })
  const ordered = risks.sort((a, b) => b.severity - a.severity)
  const unique = ordered.filter((r, i) => ordered.findIndex(o => o.kind === r.kind) === i)
  return unique.slice(0, 3).map(r => ({ ...r, before: targetValue(board, r) }))
}

function duelDetails(board, column, slot) {
  const duel = board.columns[column].cells[slot].duel
  const hit = h => h && { move: h.move, min: h.result.pctMin, max: h.result.pctMax }
  return { speed: duel.speed, rival: duel.rival, attack: hit(duel.attack), incoming: hit(duel.incoming) }
}

export function compareHealth(before, after, issue, slot) {
  const losses = []
  const totals = []
  for (const kind of ['advantage', 'speed', 'ko', 'tank', 'coverage']) {
    if (!before.columns.length) break
    const count = board => board.columns.filter(c => c[kind] > 0).length
    totals.push({ kind, before: count(before), after: count(after) })
    const lost = before.columns.filter((c, j) => c.flags[slot][kind] && !after.columns[j].flags[slot][kind])
    if (lost.length) losses.push({ kind, foes: lost.map(c => c.foe) })
  }
  const types = after.report.defense.filter(row => {
    const old = before.report.defense.find(d => d.type === row.type)
    return row.weak > old.weak || row.safe < old.safe
  }).map(row => row.type)
  const details = issue.column == null ? [] : [before, after].map(board => duelDetails(board, issue.column, slot))
  return { issue, details, after: targetValue(after, issue), total: before.columns.length, totals, losses, types }
}
