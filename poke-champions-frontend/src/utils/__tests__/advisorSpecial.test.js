import { describe, expect, it } from 'vitest'
import { buildTeam, data as development } from '../../../scripts/fixtures/advisor-m9.mjs'
import sample from '../../../scripts/fixtures/advisor-m9-holdout.json'
import swaps from '../../../scripts/fixtures/advisor-m9-swaps.json'
import fresh from '../../../scripts/fixtures/advisor-m9-fresh.json'
import { analyzeAdvisor } from '../advisorAnalysis'
import { finishMargin } from '../advisorFinish'
import { estimateOpponentSpread, legalLineup } from '../battleMatchup'
import { resolvedProfile, speedFor } from '../duelAnalysis'
import { autoOrders, initial, simulateTurn } from '../doublesTurn'
import { commanderSeats, forecast, prepareRound, recommendOrders, reserves, startSequence } from '../doublesBattle'

const team = (name, data = sample) => buildTeam('double', name, estimateOpponentSpread, data)
const profiles = name => team(name).members.map(m => resolvedProfile(m))
const move = (profile, name) => profile.member.moves.find(m => m.name === name)
const [host, commander, grass, rock, fire] = profiles('dondozo')
const [sand, rush] = profiles('tyranitar')
const lineup = [host, commander, sand, rush]
const names = rows => rows.map(r => r.fighter.pokemon.apiName)
const advisor = (ours, theirs, data) => analyzeAdvisor({
  format: 'doubles', myTeam: team(ours, data).members, opponentTeam: team(theirs, data).preview,
})

describe('發號施令', () => {
  it('同場才發動，米立龍不再出招，單體改打吃吼霸，範圍技只剩一個目標', () => {
    const state = initial(lineup)
    expect(state.hidden).toEqual(new Set([1]))
    expect(state.ranks[0]).toMatchObject({ physical: 2, special: 2, defense: 2, specialDefense: 2, speed: 2 })
    const orders = autoOrders(lineup)
    expect(orders[1]).toEqual({})
    const turn = simulateTurn(lineup, [{}, orders[1], { move: move(sand, 'rock-slide') },
      { move: move(rush, 'iron-head'), target: 1 }])
    expect(turn.log.map(a => a.i)).not.toContain(1)
    const hits = turn.log.flatMap(a => a.hits)
    expect(hits.map(h => h.j)).toEqual([0, 0])
    expect(hits.some(h => h.redirected)).toBe(true)
    expect(hits[0].hit.d.rank).toBe(2)
    expect(hits[1].hit.scenario.options.spreadHitsMultiple).toBe(false)
    expect(turn.hp[1]).toBe(commander.fighter.stats.hp)
  })

  it('引水米立龍或敵方吃吼霸不觸發', () => {
    const other = resolvedProfile({ ...commander.member, ability: 'storm-drain' })
    expect(initial([host, other, sand, rush]).hidden.size).toBe(0)
    expect(initial([host, grass, commander, rush]).hidden.size).toBe(0)
  })

  it('換入時只加一次，合體時不能換出，吃吼霸倒下後米立龍可行動', () => {
    const start = startSequence([host, grass, sand, rush], [[commander, rock], []])
    expect(start.units[0].ranks.physical).toBe(0)
    const { next } = forecast(start, [{}, { swap: 4 }, {}, {}])
    const { state } = prepareRound(next)
    expect(commanderSeats(state)).toEqual(new Set([1]))
    expect(state.units[0].ranks.physical).toBe(2)
    expect(reserves(state, 0)).toEqual([])
    expect(reserves(state, 1)).toEqual([])
    expect(recommendOrders(state)[1]).toEqual({})
    state.units[0].hp = 0
    const resumed = prepareRound(state).state
    expect(commanderSeats(resumed).size).toBe(0)
    expect(recommendOrders(resumed)[1].move).toBeTruthy()
  })

  it.each([['curly', 'physical'], ['droopy', 'defense'], ['stretchy', 'speed']])(
    '上菜命中後按 %s 形態提升能力', (form, stat) => {
      const ally = resolvedProfile({ ...commander.member, pokemon: { ...commander.member.pokemon, apiName: 'tatsugiri-' + form } })
      const frame = startSequence([host, ally, grass, rock])
      const { next } = forecast(frame, [{ move: move(host, 'order-up'), target: 2 }, {}, {}, {}])
      expect(next.units[0].ranks[stat]).toBe(3)
      expect(frame.units[0].ranks[stat]).toBe(2)
    })

  it('保留可在後排合體的組合，指定同場時地震不會誤傷米立龍', () => {
    const result = advisor('dondozo', 'latios')
    const plan = result.plans.find(p => p.key === 'aggressive')
    expect(names(plan.back)).toEqual(expect.arrayContaining(['dondozo', 'tatsugiri-curly']))
    expect(plan.positionNotes.get(1).key).toBe('commander')
    const pinned = result.plansWith([1, 0, 3, 2])[0]
    expect(pinned.picks.map(r => r.index)).toEqual([1, 0, 3, 2])
    expect(pinned.friendlyFire).toEqual([])
    expect(pinned.positionNotes.get(0).key).toBe('commanded')
  })
})

describe('沙暴與收尾', () => {
  it('撥沙實際改變出手順序才有先手收益，失去沙暴即失效', () => {
    const plan = advisor('milotic', 'gardevoir').plans[0]
    expect(names(plan.leads)).toEqual(['tyranitar-mega', 'excadrill'])
    const link = plan.leads[1].links.find(e => e.key === 'sand')
    expect(link.deltas.some(d => d.tempo > 0)).toBe(true)
    const field = initial([sand, rush, grass, rock]).field
    expect(speedFor(rush, field)).toBe(2 * speedFor(rush, { weather: 'rain' }))
    const other = resolvedProfile({ ...rush.member, ability: 'mold-breaker' })
    expect(speedFor(other, field)).toBe(speedFor(other, {}))
  })

  it('掃墓只計算已倒下的隊友，替補後仍保留計數', () => {
    const fish = profiles('salamence')[4]
    const frame = startSequence([fish, grass, sand, rush], [[rock, fire], []])
    function hit(state) {
      return forecast(state, [{ move: move(fish, 'last-respects'), target: 2 }, {}, {}, {}])
        .log.find(a => a.i === 0).hits[0].hit
    }
    expect(hit(frame).scenario.options.lastRespectsFainted).toBe(0)
    frame.units[1].hp = 0
    const replaced = prepareRound(frame).state
    expect(hit(replaced).a.alliesFainted).toBe(1)
    const oneLoss = hit(replaced).result.max
    replaced.units[1].hp = 0
    const later = prepareRound(replaced).state
    expect(hit(later).scenario.options.lastRespectsFainted).toBe(2)
    expect(hit(later).result.min).toBeGreaterThan(oneLoss)
  })

  it('大將依實際倒下數增傷，不服輸不會套用相同增傷', () => {
    const member = buildTeam('single', 'Gambit', estimateOpponentSpread).members[0]
    function damage(ability, fainted) {
      const attacker = resolvedProfile({ ...member, ability })
      const frame = startSequence([attacker, grass, host, rock], [[rush], []])
      if (fainted) frame.units[4].hp = 0
      const order = { move: move(attacker, 'kowtow-cleave'), target: 2 }
      return forecast(frame, [order, {}, {}, {}]).log.find(a => a.i === 0).hits[0].damage
    }
    expect(damage('supreme-overlord', true)).toBeGreaterThan(damage('supreme-overlord', false))
    expect(damage('defiant', true)).toBe(damage('defiant', false))
  })

  it('阿羅拉九尾對拉帝歐斯的均衡方案保留適應力掃墓手', () => {
    const plan = advisor('ninetales-alola', 'latios', { ...sample, teams: swaps }).plans[0]
    expect(names(plan.back)).toContain('basculegion-male')
    expect(plan.positionNotes.get(3).key).toBe('respects')
  })

  it('單打後手被秒無法鋪傷害，先手削血可由倒下一隻後的招式收尾', () => {
    const duel = (avgPct, first) => ({ first, attack: { avgPct }, threat: { avgPct: 100 } })
    const lead = duel(40, 1)
    const matrix = new Map([['lead', [[lead]]], ['back', [[duel(30, 1)], [duel(60, 1)]]]])
    const margin = () => finishMargin(['lead', 'back'], [0], matrix, true)
    expect(margin()).toBe(0)
    lead.first = 0
    expect(margin()).toBe(-2)
  })
})

it.each(['single', 'double'])('M9 新驗收組 %s 與開發、前次驗收及換隊友組最多重複四隻', mode => {
  expect(fresh.asOf).toBe(sample.asOf)
  const ids = (data, line) => line.split(' ').map(t => data.pokemon[t.split(':')[0]].nationalDexNumber)
  const previous = [development, sample, { ...sample, teams: swaps }].flatMap(data =>
    Object.values(data.teams[mode]).map(line => ids(data, line)))
  const anchors = Object.keys(fresh.teams[mode])
  expect(anchors).toHaveLength(mode === 'single' ? 9 : 13)
  expect(anchors.filter(id => !development[mode][id] && !sample[mode][id])).toHaveLength(9)
  for (const anchor of anchors) {
    const line = fresh.teams[mode][anchor]
    const members = ids(fresh, line)
    expect(line.split(' ').slice(1).every(t => fresh.teammateRanks[mode][anchor].slice(0, 10).includes(t.split(':')[0]))).toBe(true)
    for (const old of previous) expect(members.filter(id => old.includes(id)).length).toBeLessThanOrEqual(4)
    const built = buildTeam(mode, anchor, estimateOpponentSpread, fresh)
    expect(legalLineup(built.members.map(m => resolvedProfile(m).fighter))).toBe(true)
    previous.push(members)
  }
})
