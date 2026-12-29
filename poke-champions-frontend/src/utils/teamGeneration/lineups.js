import { diagnose, healthBoard } from './weaknesses'
import { analyzeMatchups, combinations, legalLineup } from '../battleMatchup'
import { resolvedProfile } from '../duelAnalysis'
import { squadPlans, topSix } from '../squadAnalysis'
import { speciesKey } from '../teamCheckup'
import { estimateRival } from './candidates'
import { doubleOpening, singleOpening } from './openings'
import { validSelection, validateCompleteTeam, validateTeam } from './validation'

const mean = xs => xs.reduce((sum, v) => sum + v, 0) / xs.length
const id = p => p.box.pokemon.apiName
const byName = (a, b) => id(a).localeCompare(id(b), 'en')
const usable = p => p?.fighter.moves.length > 0

export function opponentsFor(snapshot, names = []) {
  const popular = snapshot.profiles.map(m => resolvedProfile(m)).filter(usable)
  if (names.length) {
    const group = names.map(name => popular.find(p => id(p) === name) ||
      resolvedProfile(estimateRival(snapshot, name) || {}))
    if (names.length > 6 || group.some(p => !usable(p)) ||
        new Set(group.map(p => speciesKey(p.box.pokemon))).size !== names.length) throw new Error('invalidOpponent')
    return { source: 'specified', groups: [group] }
  }
  const references = new Map()
  for (const row of snapshot.seeds) {
    if (row.expired || (row.season && row.season !== snapshot.season) ||
        (row.rulesVersion && row.rulesVersion !== snapshot.rulesVersion)) continue
    const check = validateCompleteTeam(snapshot, row.slots)
    if (!check.ready) continue
    const group = check.members.map(({ slotIdx, ...m }) => resolvedProfile(m))
    if (group.some(p => !p)) continue
    group.sort(byName)
    const key = group.map(p => speciesKey(p.box.pokemon)).sort().join('|')
    const signature = JSON.stringify(group.map(p => [id(p), p.box.ability, p.box.item, p.box.teamMoves, p.nature, p.box.statPoints]))
    if (!references.has(key) || signature < references.get(key).signature) references.set(key, { group, signature })
  }
  const groups = [...references.keys()].sort().slice(0, 3).map(k => references.get(k).group)
  if (groups.length) return { source: 'reference', groups }
  const top = topSix(popular.map(p => p.member)).map(m => resolvedProfile(m))
  return top.length ? { source: 'popular', groups: [top] } : { source: 'roles', groups: [] }
}

export function legalSelections(format, members) {
  const doubles = format === 'doubles'
  return combinations(members.map(m => m.slotIdx), doubles ? 4 : 3)
    .filter(ids => validSelection(format, members, ids))
    .flatMap(ids => combinations(ids, doubles ? 2 : 1).map(lead =>
      ({ lead, back: ids.filter(i => !lead.includes(i)), ids })))
}

// Score every legal lead/back split independently. The existing advisor's
// buildPlans result only breaks ties and cannot introduce an illegal pick.
function matrix(board, foes, format, source) {
  const { own } = board
  const mode = format === 'singles' ? 'single' : 'double'
  if (source === 'popular') {
    const columns = board.columns.map(({ cells }, i) => ({ cells, foe: foes[i],
      best: cells.filter(c => c.score != null).sort((a, b) => b.score - a.score)[0] }))
    return { columns: columns.map(c => c.cells.map(cell => cell.score)),
      plans: squadPlans(own, columns, mode) }
  }
  const { rows, plans } = analyzeMatchups({ format, myTeam: own.map(p => p.member),
    opponentTeam: foes.map(p => p.member), knownOpponents: true })
  return { columns: foes.map((_, i) => rows.map(r => r.duels[i].score)), plans }
}

function rank(options, matrices, plan, request) {
  const links = plan.evidence.links.filter(l => l.kind === request.tactic)
  const rows = options.map(option => {
    const { ids, lead } = option
    const roles = new Set(ids.flatMap(i => plan.evidence.tags[i].roles))
    const link = links.find(l => lead.includes(l.from) && ids.includes(l.to))
    const fit = !links.length || !!link
    const cover = ['tailwind', 'trick-room'].includes(link?.kind) && lead.some(i => i !== link.from && plan.evidence.tags[i].roles.includes('cover'))
    const matchups = matrices.map(({ columns }) => columns.map(col => {
      const best = group => Math.max(...group.map(i => col[i] ?? -1))
      return 0.6 * best(ids) + 0.4 * best(lead)
    }))
    const scores = matchups.map(mean)
    const votes = matrices.flatMap(m => m.plans).filter(p => p.leads.every(r => lead.includes(r.index)) &&
      p.picks.every(r => ids.includes(r.index))).length
    return { ...option, fit: Number(fit), cover: Number(!!cover), votes, roles: roles.size, scores,
      average: scores.length ? mean(scores) : 0, worst: scores.length ? Math.min(...matchups.flat()) : 0 }
  })
  return rows.sort((a, b) => b.fit - a.fit || b.cover - a.cover ||
    b.average - a.average || b.worst - a.worst || b.votes - a.votes || b.roles - a.roles)
}

function alternatives(rows, chosen, groups, matrices, request, plan) {
  const others = rows.filter(r => r.ids.filter(i => !chosen.ids.includes(i)).length === 1)
  if (!others.length) return []
  const swap = (r, reason) => ({ lead: r.lead, back: r.back, ...reason,
    add: r.ids.find(i => !chosen.ids.includes(i)), drop: chosen.ids.find(i => !r.ids.includes(i)) })
  // Each omitted core gets its own legal substitution, even if two cores
  // cannot be brought together (for example, two Mega evolutions).
  const cores = request.slots.flatMap((slot, i) => {
    if (!slot || chosen.ids.includes(i)) return []
    const row = others.find(r => r.ids.includes(i))
    return row ? [swap(row, { code: 'core' })] : []
  })
  if (cores.length) return cores
  for (const [j, matrix] of matrices.entries()) {
    for (const [k, col] of matrix.columns.entries()) {
      const best = Math.max(...chosen.lead.map(i => col[i] ?? -1))
      const better = others.find(r => r.lead.some(i => !chosen.ids.includes(i) && col[i] != null && col[i] > best))
      if (better) return [swap(better, { code: 'answer', foe: id(groups[j][k]) })]
    }
  }
  for (const r of others) {
    const role = plan.evidence.tags[r.ids.find(i => !chosen.ids.includes(i))].roles
      .find(tag => !chosen.ids.some(i => plan.evidence.tags[i].roles.includes(tag)))
    if (role) return [swap(r, { code: 'role', role })]
  }
  return [swap(others[0], { code: 'reserve' })]
}

export function advisePlans(request, snapshot, plans, names = []) {
  const { source, groups } = opponentsFor(snapshot, names)
  return plans.map(plan => {
    const { members, ready } = validateTeam(request, snapshot, plan.slots)
    if (!ready) throw new Error('invalidPlan')
    const board = healthBoard(members, groups.flat(), request.format)
    const own = board.own
    const matrices = groups.map(group => matrix(board, group, request.format, source))
    const options = legalSelections(request.format, members)
    const ranked = rank(options, matrices, plan, request)
    const chosen = groups.length ? ranked[0] : ranked.find(r => r.lead.every(i => plan.selection.lead.includes(i)) &&
      r.back.every(i => plan.selection.back.includes(i)))
    if (!chosen) throw new Error('missingSelection')
    const { lead, back, average, worst } = chosen
    const selection = { lead, back, assumption: source }
    const swaps = alternatives(ranked, chosen, groups, matrices, request, plan)
    const advice = { source, count: groups.length, legal: options.length, swaps, foes: [] }
    if (groups.length) {
      const j = chosen.scores.indexOf(Math.min(...chosen.scores))
      const group = groups[j]
      const answers = matrices[j].columns.flatMap((col, k) => {
        const i = chosen.ids.filter(i => col[i] != null).sort((a, b) => col[b] - col[a])[0]
        return i == null ? [] : [{ user: i, foe: id(group[k]), score: col[i] }]
      })
      advice.answer = answers.sort((a, b) => a.score - b.score)[0]
      const pair = request.format === 'doubles' ? combinations(group, 2)
        .find(ps => legalLineup(ps.map(p => p.fighter), false)) : null
      const foes = pair ? [...pair, ...group.filter(p => !pair.includes(p))] : group
      const turn = request.format === 'singles' ? singleOpening(own, selection, foes[0])
        : pair ? doubleOpening(own, selection, foes, request.tactic) : { code: 'caution' }
      Object.assign(advice, { average, worst, turn, foes: foes.map(p => p.member) })
    }
    const opening = lead.includes(plan.opening.from) ? plan.opening : { code: 'caution', from: lead[0] }
    return { ...plan, selection, opening, advice, issues: diagnose(board) }
  })
}
