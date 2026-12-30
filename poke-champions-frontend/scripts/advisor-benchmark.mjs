// Run from the frontend directory: node scripts/advisor-benchmark.mjs [--details] [--alternate-items] [--holdout | --swap-partners | --fresh] [--turns | --all-orders] [--roll=7] [--audit]
// Frozen ranked builds, not match logs. See docs/advisor-m9.md for sampling.
import assert from 'node:assert/strict'
import { runnerImport } from 'vite'
import { data as development, buildTeam } from './fixtures/advisor-m9.mjs'

const swapPartners = process.argv.includes('--swap-partners')
const allOrders = process.argv.includes('--all-orders')
const turns = allOrders || process.argv.includes('--turns')
const roll = Number(process.argv.find(s => s.startsWith('--roll='))?.slice(7) ?? 7)
assert.ok(Number.isInteger(roll) && roll >= 0 && roll < 16)
const fresh = process.argv.includes('--fresh')
assert.ok(['--fresh', '--holdout', '--swap-partners'].filter(k => process.argv.includes(k)).length <= 1)
const holdout = fresh || swapPartners || process.argv.includes('--holdout')
const audit = holdout || process.argv.includes('--audit')
const sample = fresh ? (await import('./fixtures/advisor-m9-fresh.json', { with: { type: 'json' } })).default
  : holdout ? (await import('./fixtures/advisor-m9-holdout.json', { with: { type: 'json' } })).default : development
const data = swapPartners
  ? { ...sample, teams: (await import('./fixtures/advisor-m9-swaps.json', { with: { type: 'json' } })).default }
  : sample
const dataset = swapPartners ? 'swaps' : fresh ? 'fresh' : 'holdout'

const load = async name => (await runnerImport('./src/utils/' + name + '.js')).module
const { analyzeAdvisor } = await load('advisorAnalysis')
const { estimateOpponentSpread, legalLineup, evaluateDuel, combinations, duelField } = await load('battleMatchup')
const { startSequence, threeTurns, reserveGroups } = await load('doublesBattle')
const { resolvedProfile, rollsFor, speedFor } = await load('duelAnalysis')
const { legalPairs, rankLeads, simulateTurn, autoOrders, priority } = await load('doublesTurn')
const { parseMegaStoneInfo } = await load('battleRules')
const alternateItems = process.argv.includes('--alternate-items')
const validation = new Set(['Electric', 'Balance', 'Swift', 'Pivot', 'Offense'])
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length

// Evaluation only. The advisor never sees the fixture's item or move choices.
// Check whether an uncovered foe could be avoided with a legal selection.
function coverageFloor(mode, own, foe) {
  const doubles = mode === 'double'
  const losses = own.profiles.map(p => foe.targets.map(({ fighter }) =>
    evaluateDuel(p.fighter, { ...fighter, speedMin: fighter.speed, speedMax: fighter.speed }, { doubles }).margin <= -0.5))
  const ids = own.profiles.map((_, i) => i)
  const legal = combinations(ids, doubles ? 4 : 3).filter(team => legalLineup(team.map(i => own.profiles[i].fighter)))
  assert.ok(legal.length)
  return Math.min(...legal.map(team => foe.targets.filter((_, j) => team.every(i => losses[i][j])).length))
}

// Both sides use automatic orders. No search for an optimal response.
function autoNetKO(leads, targets) {
  return mean(legalPairs(targets).map(pair => {
    const team = [...leads, ...pair.map(i => targets[i])]
    const { hp } = simulateTurn(team, autoOrders(team, 'normal'))
    return hp.reduce((n, h, i) => h > 0 ? n : n + (i < 2 ? -1 : 1), 0)
  }))
}

// Independent singles audit. Use the actual moves, live HP and a fixed roll.
// Rotate through all six possible leads. No voluntary switches or status moves.
function singlesKO(own, foes) {
  const unit = p => ({ ...p, hp: p.fighter.stats.hp })
  const sides = [own.map(unit), foes.map(unit)]
  for (let turn = 0; turn < 3; turn++) {
    const live = sides.map(team => team.find(p => p.hp))
    const field = { ...duelField(...live.map(p => p.fighter)), format: 'singles', sides: { attacker: {}, defender: {} } }
    const active = live.map((p, i) => ({ ...p, box: { ...p.box, alliesFainted: sides[i].indexOf(p),
      hpPct: Math.min(100, (p.hp + 0.1) * 100 / p.fighter.stats.hp) } }))
    const speeds = active.map(p => speedFor(p, field, false))
    const actions = active.map((p, i) => {
      const j = i ^ 1
      const moves = p.fighter.moves.filter(m => !p.used || !['fake-out', 'first-impression'].includes(m.name))
      const hits = moves.map(m => rollsFor(p, active[j], m, field, speeds[i], speeds[j])).filter(Boolean)
      const choices = hits.map(h => ({ i, damage: Math.min(live[j].hp - Number(h.endure), h.result.rolls[roll]),
        priority: priority(p, h.move, field, p.box.hpPct === 100), move: h.move.name }))
      return choices.sort((a,b) => b.damage - a.damage || b.priority - a.priority)[0]
    }).filter(Boolean).sort((a,b) => b.priority - a.priority || speeds[b.i] - speeds[a.i])
    for (const { i, damage, move } of actions) {
      if (!live[i].hp) break
      live[i ^ 1].hp -= damage
      if (move === 'fake-out' && damage) break
    }
    live.forEach(p => { p.used = true })
  }
  return sides[0].filter(p => p.hp).length - sides[1].filter(p => p.hp).length
}

function netKO3(doubles, own, foes) {
  if (allOrders) {
    const orders = []
    function visit(ids) {
      if (ids.length === (doubles ? 4 : 3)) {
        const group = ids.map(i => foes[i])
        if (legalLineup(group.map(p => p.fighter))) orders.push(group)
        return
      }
      for (const i of foes.keys()) {
        if (ids.includes(i) || (doubles && ids.length === 1 && i < ids[0])) continue
        visit([...ids, i])
      }
    }
    visit([])
    return mean(orders.map(group => {
      if (!doubles) return singlesKO(own, group)
      const frame = startSequence([...own.slice(0,2), ...group.slice(0,2)], [own.slice(2), group.slice(2)])
      const { alive } = threeTurns(frame, roll)
      return alive[0] - alive[1]
    }))
  }
  if (!doubles) return mean(foes.map((_, i) => singlesKO(own, [0,1,2].map(k => foes[(i+k)%foes.length]))))
  return mean(legalPairs(foes).map(([a,b]) => {
    const order = [1,2,3,4].map(k => (b+k)%foes.length).filter(k => k !== a).slice(0,2)
    const back = reserveGroups(foes, [a,b], order)[0].map(i => foes[i])
    const frame = startSequence([...own.slice(0,2), foes[a], foes[b]], [own.slice(2), back])
    const { alive } = threeTurns(frame, roll)
    return alive[0] - alive[1]
  }))
}

// Evaluate recommendations against the actual four moves of each sample,
// not the eight candidate moves seen by the advisor.
function measure(mode, own, foe, plan, minimum) {
  const doubles = mode === 'double'
  const selected = plan.picks.map(r => own.profiles[r.index])
  const leads = selected.slice(0, plan.leads.length)
  assert.equal(selected.length, doubles ? 4 : 3)
  assert.ok(legalLineup(selected.map(p => p.fighter)))
  const columns = foe.targets.map(({ fighter }) => selected.map(p =>
    evaluateDuel(p.fighter, { ...fighter, speedMin: fighter.speed, speedMax: fighter.speed }, { doubles })))
  const uncovered = columns.filter(col => col.every(d => d.margin <= -0.5)).length
  if (audit) assert.ok(uncovered >= minimum)
  const lead = leads.map(p => p.fighter.pokemon.apiName)
  const back = plan.back.map(r => r.fighter.pokemon.apiName)
  const opening = doubles ? legalPairs(foe.targets).map(pair =>
    rankLeads(leads, pair.map(i => foe.targets[i]))[0].score) : columns.map(col => col[0].score)
  assert.ok(opening.every(Number.isFinite))
  const rain = leads.some(p => p.fighter.ability === 'drizzle')
  const lateLead = plan.leads.filter(r => r.reserve?.gain > 0 &&
    !(rain && r.fighter.ability === 'swift-swim')).length
  return { lead, back, ...(turns ? { netKO3: netKO3(doubles, selected, foe.targets) } : {}), opening: mean(opening), uncovered, lateLead,
    windBack: Number(doubles && plan.back.some(r => r.fighter.slugs.has('tailwind'))),
    fire: plan.friendlyFire.length,
    ...(audit ? {
      minimum,
      gapsAgainst: foe.targets.filter((_, i) => columns[i].every(d => d.margin <= -0.5)).map(p => p.fighter.pokemon.apiName),
      autoNetKO: doubles ? autoNetKO(leads, foe.targets) : null,
    } : {}) }
}

// Sensitivity check. Only change held items on the evaluation side.
// Keep forms and moves intact, reserving each original item for its owner.
function alternateBuilds(mode, members) {
  const used = new Set(members.map(m => m.heldItem))
  return members.map(m => {
    const raw = data[mode][m.pokemon.apiName]
    if (!raw) return m
    const alternate = raw.items.find(([name, rate]) => {
      // Some stone prefixes do not match the species slug (e.g. form suffixes).
      if (rate < 50 || used.has(name) || (name !== 'eviolite' && parseMegaStoneInfo({ name }))) return false
      const locked = name.startsWith('choice-') || name === 'assault-vest'
      return !locked || m.moves.every(move => move.category !== 'STATUS' || (name.startsWith('choice-') && move.name === 'trick'))
    })
    if (!alternate) return m
    used.add(alternate[0])
    return { ...m, heldItem: alternate[0] }
  })
}

const results = []
for (const mode of ['double', 'single']) {
  const teams = Object.keys(data.teams[mode]).map(name => {
    const sample = buildTeam(mode, name, estimateOpponentSpread, data)
    const profiles = sample.members.map(m => resolvedProfile(m))
    assert.ok(profiles.every(p => p?.fighter.moves.length))
    const targets = alternateItems ? alternateBuilds(mode, sample.members).map(m => resolvedProfile(m)) : profiles
    assert.ok(targets.every(p => p?.fighter.moves.length))
    return { name, ...sample, profiles, targets }
  })
  for (const own of teams) for (const foe of teams) {
    if (own === foe) continue
    const { plans } = analyzeAdvisor({ format: mode + 's', myTeam: own.members, opponentTeam: foe.preview })
    assert.equal(plans[0].key, 'balanced')
    assert.equal(new Set(plans.map(p => p.picks.map(r => r.index).sort().join(','))).size, plans.length)
    const minimum = audit ? coverageFloor(mode, own, foe) : null
    for (const plan of plans) {
      results.push({ mode, set: holdout ? dataset : validation.has(own.name) ? 'check' : 'tune', own: own.name, foe: foe.name,
        style: plan.key, ...measure(mode, own, foe, plan, minimum) })
    }
  }
}
if (process.argv.includes('--details')) console.log(JSON.stringify(results))
else {
  for (const mode of ['double', 'single']) for (const set of holdout ? [dataset] : ['tune', 'check']) {
    for (const style of ['balanced', 'safe', 'aggressive']) {
      const rows = results.filter(x => x.mode === mode && x.set === set && x.style === style)
      if (holdout) {
        const emitted = new Set(rows.map(r => r.own + '/' + r.foe))
        for (const own of Object.keys(data.teams[mode])) for (const foe of Object.keys(data.teams[mode])) {
          if (own !== foe && !emitted.has(own + '/' + foe)) console.log(mode, style, 'omitted', own, foe)
        }
      }
      const sum = k => rows.reduce((n, r) => n + r[k], 0)
      console.log(mode, set, style, rows.length, 'opening', (sum('opening')/rows.length).toFixed(3),
        'uncovered', sum('uncovered'), 'lateLead', sum('lateLead'), 'windBack', sum('windBack'), 'fire', sum('fire'),
        ...(turns ? ['netKO3', (sum('netKO3')/rows.length).toFixed(4)] : []),
        ...(audit ? ['minimum', sum('minimum')] : []),
        ...(audit && mode === 'double' ? ['autoNetKO', (sum('autoNetKO')/rows.length).toFixed(3)] : []))
    }
  }
}
