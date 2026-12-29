import { attackType, isMegaPokemon } from '../battleRules'
import { buildOpponentFighter, combinations, HITS_ALLY, slugOf } from '../battleMatchup'
import { checkTeam, speciesKey } from '../teamCheckup'
import { STAT_KEYS } from '../teamStats'
import { FIELD_MOVES } from './roles'
import { asFighter, validateTeam, validSelection } from './validation'

// Preserve identifiers, not translated strings or a reference to the draft.
export function slotChanges(before, after) {
  return after.map((next, slot) => {
    const old = before[slot]
    if (!old) return { slot, kind: 'added', fields: [] }
    const fields = []
    function compare(field, from, to) {
      if (from !== to) fields.push({ field, from, to })
    }
    for (const k of ['ability', 'baseAbility', 'heldItem']) {
      compare(k, old[k]?.name ?? null, next[k]?.name ?? null)
    }
    compare('nature', old.nature, next.nature)
    next.moves.forEach((move, i) => compare('moves.' + i, old.moves[i]?.name ?? null, move.name))
    for (const k of STAT_KEYS) compare('statPoints.' + k, old.statPoints[k], next.statPoints[k])
    return { slot, kind: fields.length ? 'changed' : 'kept', fields }
  })
}

export function tailwindGain(team, links, opponents) {
  for (const { kind, from, to } of links) {
    if (kind !== 'tailwind') continue
    const move = team[from].moves.findIndex(m => slugOf(m) === kind)
    if (move < 0) continue
    const before = asFighter(team[to]).speed
    const after = before * 2
    const foe = opponents.find(f => before < f.speed && f.speed < after)
    if (foe) return { code: 'tailwind', from, to, move, opponent: foe.pokemon.apiName,
      before, after, speed: foe.speed, assumption: 'equalPriority' }
  }
  return null
}

// Rank a small number of verifiable observations, favoring additions that
// distinguish this team. Type multipliers are not damage or win predictions.
function strengths(team, slots, defense, leaders) {
  const facts = []
  const compatible = (a, b) => !(isMegaPokemon(a.display) && isMegaPokemon(b.display))
  for (const m of team) {
    const to = m.slotIdx
    if (slots[to]) continue
    for (const row of defense) {
      if (row.values[to] >= 1) continue
      const from = row.values.findIndex((v, i) => slots[i] && v > 1 && compatible(m, team[i]))
      if (from < 0) continue
      facts.push({ code: 'resist', from, to, type: row.type, before: row.values[from],
        after: row.values[to], assumption: 'openingTypes' })
    }
    for (const [move, attack] of m.moves.entries()) {
      const type = attackType(attack)
      if (!type || team.some(other => other !== m && other.attacks.has(type))) continue
      const foe = leaders.find(f => f.multipliers[type] > 1)
      if (foe) facts.push({ code: 'coverage', to, move, type, opponent: foe.pokemon.apiName,
        after: foe.multipliers[type], assumption: 'typesOnly' })
    }
  }
  // Even a team of support sets can be described without inventing synergy.
  const added = team.filter(m => !slots[m.slotIdx])
  for (const m of added) {
    for (const [i, other] of team.entries()) {
      if (other === m || slots[i] || !compatible(m, other)) continue
      const row = defense.find(r => r.values[i] > 1 && r.values[m.slotIdx] < 1)
      if (row) facts.push({ code: 'resist', from: i, to: m.slotIdx, type: row.type,
        before: row.values[i], after: row.values[m.slotIdx], assumption: 'openingTypes' })
    }
  }
  return facts
}

function limitations(team, defense, evidence, leaders) {
  const facts = []
  for (const row of defense) {
    if (!row.weak || (row.safe && row.weak < 2)) continue
    facts.push({ code: row.safe ? 'shared' : 'exposed', type: row.type, weak: row.weak, safe: row.safe,
      slots: team.filter(m => m.defense[row.type] > 1).map(m => m.slotIdx), assumption: 'openingTypes' })
  }
  for (const clash of evidence.clashes) {
    const move = team[clash.from].moves.findIndex(m => slugOf(m) === clash.kind)
    if (move >= 0) facts.push({ code: 'clash', from: clash.from, to: clash.to, move })
  }
  for (const foe of leaders) {
    if (evidence.gaps.includes(foe.id)) facts.push({ code: 'gap', opponent: foe.pokemon.apiName, assumption: 'typesOnly' })
  }
  for (const role of evidence.absent) facts.push({ code: 'role', role })
  for (const foe of evidence.opponents) {
    if (!foe.wins.length) facts.push({ code: 'unanswered', opponent: foe.id, assumption: 'estimatedSet' })
  }
  return facts
}

function basicAdvice(format, tactic, team, evidence, risk, positive) {
  const doubles = format === 'doubles'
  const field = evidence.links.find(l => l.kind === tactic)
  const valid = combinations(team.map(m => m.slotIdx), doubles ? 4 : 3)
    .filter(ids => validSelection(format, team, ids) && (!field || (ids.includes(field.from) && ids.includes(field.to))))
  const roles = ids => new Set(ids.flatMap(i => evidence.tags[i].roles)).size
  const includesPair = ids => positive && ids.includes(positive.to) &&
    (positive.from == null || ids.includes(positive.from))
  const picks = valid.sort((a, b) => roles(b) - roles(a) ||
    Number(includesPair(b)) - Number(includesPair(a)))[0]
  if (!picks) throw new Error('missingSelection')
  const attacker = picks.find(i => team[i].attacks.size)
  const from = field?.from ?? attacker ?? picks[0]
  const lead = [from]
  if (doubles) lead.push(field?.to ?? picks.find(i => i !== from && evidence.tags[i].roles.includes('cover'))
    ?? picks.find(i => i !== from))
  const back = picks.filter(i => !lead.includes(i))
  const move = team[from].moves.findIndex(m => field
    ? FIELD_MOVES[slugOf(m)] === tactic && slugOf(m) !== 'chilly-reception'
    : attackType(m) && !(doubles && HITS_ALLY.has(slugOf(m))))
  const opening = move >= 0 ? { code: field ? 'field' : 'attack', from, move }
    : { code: 'caution', from }
  let improvement = { ...risk }
  if (risk.code === 'shared') {
    const answers = team.filter(m => m.defense[risk.type] < 1)
    const answer = back.map(i => team[i]).find(m => answers.includes(m)) ||
      answers.find(m => lead.includes(m.slotIdx)) || answers[0]
    improvement = { code: 'shared', type: risk.type, to: answer.slotIdx, after: answer.defense[risk.type] }
  }
  return { selection: { lead, back, assumption: 'roles' }, opening, improvement }
}

function signature(fact) {
  return [fact.code, fact.type, fact.opponent, fact.role, fact.weak, fact.safe].join('|')
}

export function explainPlans(request, snapshot, plans) {
  const options = plans.map(plan => {
    const checked = validateTeam(request, snapshot, plan.slots)
    if (!checked.ready) throw new Error('invalidPlan')
    const { team, defense } = checkTeam(checked.members, snapshot)
    const { evidence } = plan
    const unique = team.map(m => plans.every(p => p === plan || !p.species.split('|').includes(speciesKey(m.pokemon))))
    const facts = strengths(team, request.slots, defense, snapshot.leaders)
    const positive = facts.find(f => unique[f.to]) || facts[0]
    const opponents = snapshot.profiles.filter(m => evidence.opponents.some(o => o.id === m.pokemon.apiName))
      .map(buildOpponentFighter)
    const speed = request.tactic === 'trick-room' ? null : tailwindGain(team, evidence.links, opponents)
    const risks = limitations(team, defense, evidence, snapshot.leaders)
    return { plan, team, positive, speed, risks }
  })
  return options.map(({ plan, team, positive, speed, risks }) => {
    const risk = risks.find(r => options.every(o => o.plan === plan ||
      !o.risks.some(other => signature(other) === signature(r)))) || risks[0] ||
      { code: 'bench', count: request.format === 'doubles' ? 2 : 3 }
    const advice = basicAdvice(request.format, request.tactic, team, plan.evidence, risk, positive)
    const reasons = [positive, speed].filter(Boolean)
    if (!reasons.length) {
      const [from, to] = [...advice.selection.lead, ...advice.selection.back]
      reasons.push({ code: 'pair', from, to, move: 0, otherMove: 0 })
    }
    return { ...plan, format: request.format, rulesVersion: request.rulesVersion,
      changes: slotChanges(request.slots, plan.slots), reasons, risk, ...advice }
  })
}
