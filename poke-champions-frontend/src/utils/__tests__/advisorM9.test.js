import { describe, expect, it } from 'vitest'
import { buildTeam } from '../../../scripts/fixtures/advisor-m9.mjs'
import { analyzeAdvisor } from '../advisorAnalysis'
import { resolvedProfile } from '../duelAnalysis'
import { legalPairs, rankLeads } from '../doublesTurn'
import { buildMyFighter, estimateOpponentSpread, evaluateDuel } from '../battleMatchup'

function matchup(ours, theirs, format = 'double') {
  const { members } = buildTeam(format, ours, estimateOpponentSpread)
  const { preview } = buildTeam(format, theirs, estimateOpponentSpread)
  return analyzeAdvisor({ format: format + 's', myTeam: members, opponentTeam: preview })
}
const names = rows => rows.map(row => row.fighter.pokemon.apiName)

// Check coverage against the specified build, hidden from team preview.
function uncovered(plan, format, opponent) {
  const { members } = buildTeam(format, opponent, estimateOpponentSpread)
  return members.map(buildMyFighter).filter(foe => plan.picks.every(({ fighter }) =>
    evaluateDuel(fighter, { ...foe, speedMin: foe.speed, speedMax: foe.speed },
      { doubles: format === 'double' }).margin <= -0.5)).map(foe => foe.pokemon.apiName)
}

describe('M9 排位隊伍選出', () => {
  it.each([
    ['Offense', 'aggressive', 'mimikyu-disguised', 'basculegion-male'],
    ['Fish', 'safe', 'primarina', 'lucario-mega-z'],
  ])('單打 %s 對 Gambit 的 %s 保留首發，以後排補足零倒下時的對位', (ours, key, lead, partner) => {
    const { plans } = matchup(ours, 'Gambit', 'single')
    const plan = plans.find(p => p.key === key)
    expect(names(plan.leads)).toEqual([lead])
    expect(names(plan.back).sort()).toEqual(['garchomp', partner].sort())
    expect(uncovered(plan, 'single', 'Gambit')).toEqual([])
    expect(new Set(plans.map(p => names(p.picks).sort().join(','))).size).toBe(3)
  })

  it.each(['Pivot', 'Offense'])('單打 %s 對 Sand 的搶攻後排能應付超級暴飛龍', ours => {
    const plan = matchup(ours, 'Sand', 'single').plans.find(p => p.key === 'aggressive')
    expect(uncovered(plan, 'single', 'Sand')).toEqual([])
  })

  it('單打搶攻只在一般道具夠常見時考慮非 Mega 型態，保留對位表的主要預估', () => {
    const { members } = buildTeam('single', 'Offense', estimateOpponentSpread)
    const { preview } = buildTeam('single', 'Gambit', estimateOpponentSpread)
    const sash = preview[1].itemRates.find(item => item.slug === 'focus-sash')
    function run(rate) {
      sash.rate = rate
      const result = analyzeAdvisor({ format: 'singles', myTeam: members, opponentTeam: preview })
      expect(result.opponents[1].fighter.pokemon.apiName).toBe('garchomp-mega-z')
      return result.plans.find(p => p.key === 'aggressive')
    }
    const rare = run(0.149)
    const common = run(0.15)
    expect(names(common.leads)).toEqual(names(rare.leads))
    expect(uncovered(rare, 'single', 'Gambit')).toEqual(['garchomp'])
    expect(uncovered(common, 'single', 'Gambit')).toEqual([])
  })

  it.each([
    ['Terrain', 'Electric', ['rillaboom', 'primarina']],
    ['Swift', 'Balance', ['pelipper', 'rillaboom']],
  ])('雙打 %s 對 %s 的穩健方案比較接近的首發組合', (ours, theirs, leads) => {
    const { plans } = matchup(ours, theirs)
    const plan = plans.find(p => p.key === 'safe')
    expect(names(plan.leads)).toEqual(leads)
    expect(uncovered(plan, 'double', theirs)).toEqual([])
  })

  it.each([
    ['Endgame', 'Psy', 'safe'],
    ['Endgame', 'Snow', 'aggressive'],
    ['Room', 'Snow', 'aggressive'],
    ['Rain', 'Terrain', 'aggressive'],
  ])('雙打 %s 對 %s 的 %s 不留下整隊都劣勢的對位', (ours, theirs, style) => {
    const plan = matchup(ours, theirs).plans.find(p => p.key === style)
    expect(uncovered(plan, 'double', theirs)).toEqual([])
  })

  it('雨隊對雪隊能以降雨和悠游自如開局，避免互相抵消的控速組合', () => {
    const result = matchup('Rain', 'Snow')
    expect(names(result.plans[0].leads)).toEqual(['pelipper', 'swampert-mega'])
    // Both setters are still legal when pinned. Only one speed direction
    // may contribute to the support counts and the position explanations.
    const pinned = result.plansWith([0, 3])
    expect(pinned.length).toBeGreaterThan(0)
    for (const plan of pinned) {
      expect(names(plan.leads)).toEqual(['pelipper', 'sinistcha'])
      const effects = [
        ...[...plan.supportNotes.values()].flat().map(n => n.key),
        ...[...plan.positionNotes.values()].map(n => n.effect),
      ]
      expect(new Set(effects.filter(key => key === 'tailwind' || key === 'trickRoom')).size).toBe(1)
    }
  })

  it('晴天順風隊遇雪隊，風妖精仍能和雷吉鐸拉戈配對首發', () => {
    const { plans } = matchup('Sun', 'Snow')
    expect(names(plans[0].leads)).toEqual(['whimsicott', 'regidrago'])
    expect(plans[0].positionNotes.get(0).effect).toBe('tailwind')
  })

  it('選到適應力掃墓手時能保留到後排，悠游自如則可與雨天聯動', () => {
    const normal = matchup('Endgame', 'Electric').plans[0]
    const swift = matchup('Swift', 'Sun').plans[0]
    expect(names(normal.back)).toContain('basculegion-male')
    expect(names(swift.leads)).toEqual(['pelipper', 'basculegion-male'])
  })

  it('單打大將收尾與雙打不服輸的站位分開評估', () => {
    const singles = matchup('Gambit', 'Fish', 'single')
    expect(singles.rows[0].fighter.ability).toBe('supreme-overlord')
    expect(singles.plans.some(p => names(p.back).includes('kingambit'))).toBe(true)
    const doubles = matchup('Endgame', 'Room')
    expect(doubles.rows[1].fighter.ability).toBe('defiant')
    expect(doubles.plans.some(p => names(p.leads).includes('kingambit'))).toBe(true)
  })
})

describe('M9 雙打首發退步對局', () => {
  // Minimum opening scores from before the first round of tuning. Evaluate
  // the chosen pair against the fixture builds only after making the pick.
  it.each([
    ['Endgame', 'Electric', 'balanced', 1.385730],
    ['Electric', 'Terrain', 'balanced', 1.560708],
    ['Balance', 'Rain', 'balanced', 2.189352],
    ['Endgame', 'Sun', 'safe', 1.468860],
    ['Endgame', 'Room', 'safe', 1.238003],
    ['Room', 'Snow', 'safe', 2.658272],
    ['Room', 'Endgame', 'safe', 2.408408],
    ['Rain', 'Terrain', 'safe', 1.351243],
    ['Rain', 'Electric', 'safe', 1.870360],
    ['Electric', 'Endgame', 'safe', 0.948519],
    ['Swift', 'Psy', 'safe', 2.600793],
    ['Snow', 'Psy', 'aggressive', 2.203974],
    ['Rain', 'Electric', 'aggressive', 1.870360],
    ['Psy', 'Room', 'aggressive', 1.513758],
  ])('%s 對 %s 的 %s 恢復開場分數並維持完整覆蓋', (ours, theirs, style, minimum) => {
    const { plans } = matchup(ours, theirs)
    const plan = plans.find(p => p.key === style)
    const leads = plan.leads.map(r => resolvedProfile(r.member))
    const foes = buildTeam('double', theirs, estimateOpponentSpread).members.map(m => resolvedProfile(m))
    const scores = legalPairs(foes).map(pair => rankLeads(leads, pair.map(i => foes[i]))[0].score)
    expect(scores.reduce((a, b) => a + b, 0) / scores.length).toBeGreaterThanOrEqual(minimum - 1e-6)
    expect(uncovered(plan, 'double', theirs)).toEqual([])
    expect(plan.friendlyFire).toEqual([])
    expect(plan.back.some(r => r.fighter.slugs.has('tailwind'))).toBe(false)
    expect(new Set(plans.map(p => names(p.picks).sort().join(','))).size).toBe(3)
  })

  it('穩健與搶攻可為同一位降雨手選擇不同搭檔，固定四人時仍遵守指定順序', () => {
    const result = matchup('Rain', 'Electric')
    const safe = result.plans.find(p => p.key === 'safe')
    const aggressive = result.plans.find(p => p.key === 'aggressive')
    expect(names(safe.leads)).toEqual(['pelipper', 'sinistcha'])
    expect(names(aggressive.leads)).toEqual(['pelipper', 'gholdengo'])
    expect(names(safe.back)).toContain('swampert-mega')
    expect(names(aggressive.back)).toContain('swampert-mega')
    const fixed = [1, 0, 3, 2]
    expect(result.plansWith(fixed)[0].picks.map(r => r.index)).toEqual(fixed)
  })
})
