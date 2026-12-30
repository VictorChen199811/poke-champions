import { describe, expect, it } from 'vitest'
import { analyzeMatchups, buildMyFighter, evaluateDuel } from '../battleMatchup'
import { projectReserve, scoreLineup } from '../lineupScoring'
import roster from './fixtures/starterRoster.json'

const extraMoves = [
  { name: 'last-respects', type: 'ghost', category: 'PHYSICAL', power: 50 },
  { name: 'wave-crash', type: 'water', category: 'PHYSICAL', power: 120 },
  { name: 'aqua-jet', type: 'water', category: 'PHYSICAL', power: 40 },
]
function member(id, ability, moves) {
  const species = name => roster.pokemon.find(p => p.apiName === name)
  const pokemon = id === 'basculegion-male'
    ? { ...species('basculegion-female'), apiName: id, attack: 112, specialAttack: 80,
        moves: ['last-respects', 'wave-crash', 'aqua-jet', 'protect'] }
    : species(id)
  return { pokemon, types: pokemon.types, ability: ability || pokemon.abilities[0],
    moves: (moves || pokemon.moves).slice(0, 4).map(name => [...roster.moves, ...extraMoves].find(m => m.name === name)) }
}

const wind = member('whimsicott', 'prankster')
const fish = member('basculegion-male', 'adaptability')
const king = member('kingambit', 'supreme-overlord', ['iron-head', 'kowtow-cleave', 'sucker-punch', 'protect'])
const sample = {
  format: 'doubles',
  myTeam: [wind, member('sylveon', 'pixilate'), fish, king, member('garchomp', 'rough-skin'), member('rotom-wash', 'levitate')],
  opponentTeam: ['charizard', 'metagross', 'froslass', 'garchomp', 'hatterene', 'sylveon'].map(id => member(id)),
}
const ids = rows => rows.map(r => r.index)

// Give otherwise identical members different species so legality filtering
// cannot explain changes in the ranking.
function copy(model, dex, speed, extra = {}) {
  return { ...model, ...extra, pokemon: { ...model.pokemon, nationalDexNumber: dex, apiName: 'test-' + dex, speed } }
}
const attack = member('sylveon', 'pixilate', ['moonblast'])
const foe = copy(attack, 101, 100)
const teammates = speed => [11, 12, 13].map(id => copy(attack, id, speed))
function run(myTeam, opponent = foe) {
  return analyzeMatchups({ format: 'doubles', myTeam, opponentTeam: [opponent], knownOpponents: true })
}

describe('選出時機', () => {
  it('六對六的均衡及穩健方案讓順風手開場，掃墓與大將留在後排', () => {
    const { plans } = analyzeMatchups(sample)
    expect(plans.map(p => p.key)).toEqual(['balanced', 'safe', 'aggressive'])
    for (const p of plans.slice(0, 2)) {
      expect(ids(p.leads)).toContain(0)
      expect(ids(p.back).sort()).toEqual([2, 3])
      expect(p.positionNotes.get(0)).toEqual({ key: 'setup', effect: 'tailwind' })
      expect(p.positionNotes.get(2).key).toBe('respects')
      expect(p.positionNotes.get(3).key).toBe('overlord')
    }
    expect(new Set(plans.map(p => ids(p.picks).sort().join()))).toHaveLength(3)
  })

  it('單打也比較後期收益，不把雙打順風支援加進去', () => {
    const { plans, rows } = analyzeMatchups({ ...sample, format: 'singles' })
    expect(ids(plans[0].back).sort()).toEqual([2, 3])
    expect(rows.every(row => row.links.length === 0)).toBe(true)
  })

  it('指定首發或完整四人時遵守順序，解除後重新按時機排名', () => {
    const result = analyzeMatchups(sample)
    for (const p of result.plansWith([2, 3])) expect(ids(p.leads)).toEqual([2, 3])
    const [locked] = result.plansWith([3, 2, 0, 4])
    expect(ids(locked.picks)).toEqual([3, 2, 0, 4])
    expect(locked.positionNotes.get(3).key).toBe('locked')
    expect(ids(result.plansWith([])[0].picks)).toEqual(ids(result.plans[0].picks))
  })

  it.each([[3, [1, 2]], [4, [1, 2, 3]]])('只試算已選 %i 隻的可能倒下數，包含提前換入', (count, expected) => {
    const calls = []
    const profile = projectReserve([{ score: 0 }], count, n => {
      calls.push(n)
      return [{ score: 1 }]
    })
    expect(calls).toEqual(expected)
    expect(profile.cells[0].score).toBeCloseTo(count === 3 ? 0.8 : 0.85)
  })

  it('同一隻換招或換特性就失去後期加成，對位表仍用零倒下的傷害', () => {
    const noRespects = { ...fish, moves: fish.moves.slice(1) }
    const defiant = { ...king, ability: 'defiant' }
    const test = (a, b) => run([a, b, ...teammates(70).slice(0, 2)], member('metagross')).rows
    const [a, b] = test(fish, king)
    const [c, d] = test(noRespects, defiant)
    expect(c.reserve).toBeUndefined()
    expect(d.reserve).toBeUndefined()
    expect(a.reserve.gain).toBeGreaterThan(0)
    expect(b.reserve.gain).toBeGreaterThan(0)
    expect(b.duels[0].attack.avgPct).toBe(d.duels[0].attack.avgPct)
    const target = buildMyFighter(member('metagross'))
    const against = { ...target, speedMin: target.speed, speedMax: target.speed }
    for (const row of [a, b]) {
      const damage = [0, 1, 2, 3].map(alliesFainted =>
        evaluateDuel(row.fighter, against, { doubles: true, alliesFainted }).attack.avgPct)
      expect(damage[0]).toBe(row.duels[0].attack.avgPct)
      expect(damage[3]).toBeGreaterThan(damage[0])
    }
  })

  it('掃墓打不到一般屬性，不給後期加分', () => {
    const { rows } = run([fish, ...teammates(70)], member('farigiraf'))
    expect(rows[0].reserve.gain).toBeCloseTo(0)
    expect(rows[0].reserve.cells[0].score).toBeCloseTo(rows[0].duels[0].score)
  })

  it('順風只在能搶到先手時加分，後排支援不會提前套在首發上', () => {
    const { rows, plans } = run([...teammates(65), wind])
    expect(ids(plans[0].leads)).toContain(3)
    const front = scoreLineup(rows, [rows[0], rows[3]], 0)
    const back = scoreLineup(rows, [rows[0], rows[1]], 0)
    expect(front.cells.get(0)[0].score).toBeGreaterThan(rows[0].duels[0].score)
    expect(back.cells.get(0)[0].score).toBe(rows[0].duels[0].score)
    expect(front.scores.balanced).toBeGreaterThan(back.scores.balanced)
    const fast = run([...teammates(140), wind])
    expect(fast.rows[0].links[0].benefit).toBe(0)
    expect(fast.plans[0].positionNotes.get(3).effect).toBeUndefined()
    const plain = run([...teammates(65), { ...wind, ability: 'infiltrator' }])
    expect(plain.rows[0].links[0].benefit).toBeLessThan(rows[0].links[0].benefit)
    const noWind = run([...teammates(65), { ...wind, moves: [wind.moves[1]] }])
    expect(noWind.rows[0].links).toHaveLength(0)
  })

  it('戲法空間只讓慢速隊友受益', () => {
    const room = member('hatterene', 'magic-bounce', ['trick-room', 'psychic'])
    const slow = run([...teammates(50), room])
    const fast = run([...teammates(150), room])
    expect(slow.rows[0].links[0].benefit).toBeGreaterThan(0)
    expect(fast.rows[0].links[0].benefit).toBeLessThan(0)
    expect(slow.plans[0].positionNotes.get(3).effect).toBe('trickRoom')
    expect(fast.plans[0].positionNotes.get(3).effect).toBeUndefined()
  })

  it('降雨能讓悠游自如的幽尾玄魚開場，並非按物種固定後排', () => {
    const pelipper = member('pelipper', 'drizzle', ['hurricane', 'protect'])
    const swimmer = { ...fish, ability: 'swift-swim' }
    const { rows, plans } = run([pelipper, swimmer, ...teammates(70).slice(0, 2)], member('charizard', 'blaze'))
    expect(rows[1].links[0].key).toBe('rain')
    expect(rows[1].links[0].benefit).toBeGreaterThan(0)
    expect(ids(plans[0].leads).sort()).toEqual([0, 1])
    expect(plans[0].positionNotes.get(1)).toEqual({ key: 'benefit', effect: 'rain' })
  })
})

describe('支援條件與收尾角色', () => {
  it('冰凍之風須命中且能降低速度，電磁波不影響免疫對象', () => {
    const withMove = (move, enemy) => {
      const setter = { ...wind, moves: [move] }
      return run([...teammates(80), setter], enemy).rows[0].links[0].benefit
    }
    const icy = { name: 'icy-wind', type: 'ice', power: 55, category: 'SPECIAL' }
    const wave = { name: 'thunder-wave', type: 'electric', category: 'STATUS' }
    expect(withMove(icy, foe)).toBeGreaterThan(0)
    expect(withMove(icy, { ...foe, heldItem: 'covert-cloak' })).toBe(0)
    expect(withMove(icy, { ...foe, ability: 'clear-body' })).toBe(0)
    expect(withMove(wave, foe)).toBeGreaterThan(0)
    expect(withMove(wave, { ...foe, types: ['ground'] })).toBe(0)
    expect(withMove(wave, { ...foe, types: ['dark'] })).toBe(0)
  })

  it('兩隻順風手同時首發，開場支援只算一次', () => {
    const setters = [copy(wind, 7, 70), copy(wind, 8, 70)]
    const { rows } = run([...setters, ...teammates(70).slice(0, 2)])
    const split = scoreLineup(rows, rows.slice(0, 2), 0)
    expect(split.setup.map(x => x.key)).toEqual(['tailwind'])
  })

  it('電氣場地與衝浪之尾的加速收益取決於隊友實際特性', () => {
    const setter = copy(attack, 7, 75, { ability: 'electric-surge' })
    const team = teammates(60)
    team[0].ability = 'surge-surfer'
    const { rows } = run([...team, setter])
    expect(rows[0].links[0].key).toBe('electric')
    expect(rows[0].links[0].benefit).toBeGreaterThan(0)
    expect(rows[1].links[0].benefit).toBe(0)
  })

  it('只有用得上擊倒後能力提升的招式才獲得收尾加分', () => {
    const special = copy(attack, 7, 80, { ability: 'moxie' })
    const physical = copy(king, 8, 80, { ability: 'moxie' })
    const { rows } = run([special, physical, ...teammates(70).slice(0, 2)])
    expect(rows[0].cleanupBoost).toEqual([false])
    expect(rows[1].cleanupBoost).toEqual([true])
    const [locked] = run([special, physical, ...teammates(70).slice(0, 2)]).plansWith([2, 3, 0, 1])
    expect(locked.positionNotes.get(1).key).toBe('snowball')
    expect(locked.positionNotes.get(0).key).not.toBe('snowball')
  })

  it('只有不服輸實際觸發且對位有利時才建議利用威嚇', () => {
    const defiant = { ...king, ability: 'defiant' }
    const enemy = { ...foe, ability: 'intimidate' }
    const team = [defiant, ...teammates(60)]
    const [plan] = run(team, enemy).plans
    expect(plan.positionNotes.get(0)).toEqual({ key: 'counter', target: 0 })
    const [plain] = run([{ ...defiant, heldItem: 'clear-amulet' }, ...team.slice(1)], enemy).plans
    expect(plain.positionNotes.get(0).key).not.toBe('counter')
  })
})
