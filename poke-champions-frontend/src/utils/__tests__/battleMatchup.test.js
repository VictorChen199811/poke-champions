import { describe, expect, it } from 'vitest'
import { analyzeMatchups, buildMyFighter, buildOpponentFighter, estimateOpponentSpread, evaluateDuel, speedVerdict } from '../battleMatchup'

const mon = (apiName, types, stats, extra = {}) => ({
  apiName, types, hp: 80, attack: 80, defense: 80, specialAttack: 80, specialDefense: 80, speed: 80, ...stats, ...extra,
})
const move = (name, type, category, power, rate) => ({ name, type, category, power, ...(rate == null ? {} : { rate }) })

const EQ = move('earthquake', 'ground', 'PHYSICAL', 100)
const TACKLE = move('tackle', 'normal', 'PHYSICAL', 40)
const PROTECT = move('protect', 'normal', 'STATUS', null)

const garchomp = mon('garchomp', ['dragon', 'ground'], { hp: 108, attack: 130, defense: 95, specialAttack: 80, specialDefense: 85, speed: 102 })
const heatran = mon('heatran', ['fire', 'steel'], { hp: 91, attack: 90, defense: 106, specialAttack: 130, specialDefense: 106, speed: 77 })
const blissey = mon('blissey', ['normal'], { hp: 255, attack: 10, defense: 10, specialAttack: 75, specialDefense: 135, speed: 55 })

const my = (pokemon, moves, extra = {}) => ({ pokemon, types: pokemon.types, moves, nature: 'serious', statPoints: {}, ...extra })
const duel = (a, b, opt) => evaluateDuel(buildMyFighter(a), buildOpponentFighter(b), opt)

describe('對手配置假設', () => {
  it('速度快的物攻手投攻擊與速度，慢的特攻手投 HP 與特攻', () => {
    expect(estimateOpponentSpread(garchomp, [EQ])).toMatchObject({ nature: 'jolly', attackKey: 'attack', statPoints: { attack: 32, speed: 32 } })
    expect(estimateOpponentSpread(heatran, [move('heat-wave', 'fire', 'SPECIAL', 95)]))
      .toMatchObject({ nature: 'modest', attackKey: 'specialAttack', statPoints: { specialAttack: 32, hp: 32, speed: 0 } })
  })

  it('能力點數總和不超過 66', () => {
    for (const p of [garchomp, heatran]) {
      const sum = Object.values(estimateOpponentSpread(p, []).statPoints).reduce((a, b) => a + b, 0)
      expect(sum).toBe(66)
    }
  })

  it('採用率太低的招式不算威脅，變化招式也不算', () => {
    const f = buildOpponentFighter({ pokemon: garchomp, types: garchomp.types, moves: [{ ...EQ, rate: 0.9 }, { ...TACKLE, rate: 0.05 }, { ...PROTECT, rate: 0.9 }] })
    expect(f.moves.map((m) => m.name)).toEqual(['earthquake'])
    expect(f.estimated).toBe(false)
  })

  it('沒有招式資料時用本身屬性估算並標示', () => {
    const f = buildOpponentFighter({ pokemon: garchomp, types: garchomp.types, moves: [] })
    expect(f.estimated).toBe(true)
    expect(f.moves.map((m) => m.type)).toEqual(['dragon', 'ground'])
  })

  it('圍巾夠常見時，最快速度算進圍巾', () => {
    const opp = { pokemon: garchomp, types: garchomp.types, moves: [EQ] }
    const normal = buildOpponentFighter(opp)
    const scarf = buildOpponentFighter({ ...opp, itemRates: [{ slug: 'choice-scarf', rate: 0.15 }] })
    expect(scarf.speedMax).toBe(Math.floor(normal.speedMax * 1.5))
    expect(scarf.speed).toBe(normal.speed)
  })
})

describe('速度判斷', () => {
  it('只有快過或慢過整個範圍才算確定', () => {
    const opp = { speedMin: 100, speed: 130, speedMax: 150 }
    expect([160, 140, 130, 110, 90].map((s) => speedVerdict(s, opp))).toEqual(['sure', 'likely', 'tie', 'unlikely', 'never'])
  })
})

describe('單一對位', () => {
  const foe = { pokemon: heatran, types: heatran.types, moves: [move('heat-wave', 'fire', 'SPECIAL', 95, 0.9)] }

  it('招式威力會影響結果', () => {
    const strong = duel(my(garchomp, [EQ]), foe)
    const weak = duel(my(garchomp, [{ ...EQ, power: 10 }]), foe)
    expect(strong.attack.pctMax).toBeGreaterThan(weak.attack.pctMax * 5)
    expect(strong.attack.ko).toMatchObject({ hits: 1, chance: 1 })
    expect(strong.verdict).toBe('great')
    expect(strong.score).toBeGreaterThan(weak.score)
  })

  it('特性免疫時沒有可用的攻擊', () => {
    const d = duel(my(garchomp, [EQ]), { ...foe, ability: 'levitate' })
    expect(d.attack).toBeNull()
  })

  it('對手持有氣勢披帶時，一擊擊倒改算兩擊', () => {
    const d = duel(my(garchomp, [EQ]), { ...foe, heldItem: 'focus-sash' })
    expect(d.attack).toMatchObject({ endured: true, ko: { hits: 2 } })
  })

  it('先制招式蓋過速度差', () => {
    const slow = my(blissey, [move('quick-attack', 'normal', 'PHYSICAL', 40)])
    expect(duel(slow, foe)).toMatchObject({ speed: 'sure', byPriority: true })
  })

  it('雙打時全體技傷害較低', () => {
    const single = duel(my(garchomp, [EQ]), foe, { doubles: false })
    const double = duel(my(garchomp, [EQ]), foe, { doubles: true })
    expect(double.attack.pctMax).toBeLessThan(single.attack.pctMax)
  })
})

describe('支援效果', () => {
  const CC = move('close-combat', 'fighting', 'PHYSICAL', 120, 0.9)
  const FAKE_OUT = move('fake-out', 'normal', 'PHYSICAL', 40)
  const fighterMon = mon('machamp', ['fighting'], { attack: 130, speed: 55 })
  const foe = (ability, extra) => ({ pokemon: fighterMon, types: ['fighting'], moves: [CC], ability, ...extra })
  const mine = my(garchomp, [EQ])

  it('威嚇降低對手的物理傷害，不服輸反而提高', () => {
    const base = duel(mine, foe('guts')).threat.pctMax
    expect(duel({ ...mine, ability: 'intimidate' }, foe('guts')).threat.pctMax).toBeLessThan(base)
    expect(duel({ ...mine, ability: 'intimidate' }, foe('inner-focus')).threat.pctMax).toBe(base)
    expect(duel({ ...mine, ability: 'intimidate' }, foe('defiant')).threat.pctMax).toBeGreaterThan(base)
  })

  it('擊掌奇襲先造成傷害並打破氣勢披帶，對幽靈屬性無效', () => {
    const sash = foe('guts', { heldItem: 'focus-sash', pokemon: { ...fighterMon, hp: 20, defense: 20 } })
    expect(duel(mine, sash).attack.endured).toBe(true)
    const d = duel(my(garchomp, [EQ, FAKE_OUT]), sash)
    expect(d.attack).toMatchObject({ slug: 'earthquake', endured: false })
    expect(d.attack.opener.slug).toBe('fake-out')
    const ghost = { ...sash, types: ['ghost'] }
    expect(duel(my(garchomp, [EQ, FAKE_OUT]), ghost).attack.opener).toBeUndefined()
  })

  it('順風與戲法空間改變先後手，牆降低傷害', () => {
    const a = buildMyFighter(my(heatran, [EQ]))
    const b = buildOpponentFighter({ pokemon: garchomp, types: garchomp.types, moves: [{ ...EQ, rate: 1 }] })
    expect(evaluateDuel(a, b).speed).toBe('never')
    expect(evaluateDuel(a, b, { support: 'tailwind' }).speed).toBe('sure')
    expect(evaluateDuel(a, b, { support: 'trickRoom' }).speed).toBe('sure')
    expect(evaluateDuel(a, b, { support: 'reflect' }).threat.pctMax).toBeLessThan(evaluateDuel(a, b).threat.pctMax)
    expect(evaluateDuel(a, b, { support: 'lightScreen' }).threat.pctMax).toBe(evaluateDuel(a, b).threat.pctMax)
  })

  it('擊掌奇襲的掩護對幽靈屬性對手無效，看我嘛則有效', () => {
    const FOLLOW = move('follow-me', 'normal', 'STATUS', null)
    const ghost = { pokemon: mon('gengar', ['ghost'], { speed: 110 }), types: ['ghost'], moves: [move('shadow-ball', 'ghost', 'SPECIAL', 80, 0.9)] }
    const team = (support) => [my(heatran, [EQ]), my(heatran, [EQ]), my(heatran, [EQ]), my(blissey, [support])]
    const run = (support) => analyzeMatchups({ format: 'doubles', myTeam: team(support), opponentTeam: [ghost] }).rows[3].covers
    expect(run(FAKE_OUT)).toEqual([false])
    expect(run(FOLLOW)).toEqual([true])
  })

  it('雙打時順風手能被選上，單打不計', () => {
    const TAILWIND = move('tailwind', 'flying', 'STATUS', null)
    const slow = my(heatran, [move('ice-beam', 'ice', 'SPECIAL', 90)])
    const user = my(blissey, [TAILWIND], { ability: 'prankster' })
    const wall = my(blissey, [PROTECT])
    const opponentTeam = [{ pokemon: garchomp, types: garchomp.types, moves: [{ ...EQ, rate: 1 }] }]
    const myTeam = [slow, slow, slow, wall, user]
    const d = analyzeMatchups({ format: 'doubles', myTeam, opponentTeam })
    expect(d.plans[0].picks.map((r) => r.index)).toContain(4)
    expect(d.plans[0].supportNotes.get(4)).toEqual([{ key: 'tailwind', improved: 3 }])
    expect(d.rows[4].uncountedMoves).toEqual([])
    const s = analyzeMatchups({ format: 'singles', myTeam, opponentTeam })
    expect(s.plans[0].supportNotes.size).toBe(0)
    expect(s.rows[4].uncountedMoves).toHaveLength(1)
  })
})

describe('選出推薦', () => {
  const foe = { pokemon: heatran, types: heatran.types, moves: [move('heat-wave', 'fire', 'SPECIAL', 95, 0.9)] }
  const good = my(garchomp, [EQ])
  const bad = my(blissey, [PROTECT, TACKLE])

  it('人數不足時只給對位表，不給推薦', () => {
    const r = analyzeMatchups({ format: 'singles', myTeam: [good, null], opponentTeam: [foe] })
    expect(r.ready).toBe(false)
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].duels).toHaveLength(1)
  })

  it('單打選 3 首發 1、雙打選 4 首發 2，首發排在最前面', () => {
    const team = [bad, good, bad, bad, bad]
    const [s] = analyzeMatchups({ format: 'singles', myTeam: team, opponentTeam: [foe, null] }).plans
    expect([s.picks.length, s.leads.length, s.bench.length]).toEqual([3, 1, 2])
    expect(s.leads[0].index).toBe(1)
    const [d] = analyzeMatchups({ format: 'doubles', myTeam: team, opponentTeam: [foe] }).plans
    expect([d.picks.length, d.leads.length, d.bench.length]).toEqual([4, 2, 1])
    expect(d.picks.slice(0, 2)).toEqual(d.leads)
  })

  it('最多選 1 隻超級進化', () => {
    const mega = my({ ...garchomp, apiName: 'garchomp-mega', mega: true }, [EQ])
    const r = analyzeMatchups({ format: 'singles', myTeam: [mega, mega, good, bad], opponentTeam: [foe] })
    r.plans.forEach((plan) => expect(plan.picks.filter((p) => p.fighter.isMega)).toHaveLength(1))
    expect(r.plans[0].bench[0].row.fighter.isMega).toBe(true)
    expect(r.plans[0].bench[0].reason).toBe('mega')
  })

  it('列出沒有人能應對的對手與未計分的變化招式', () => {
    const wall = my(blissey, [PROTECT])
    const r = analyzeMatchups({ format: 'singles', myTeam: [wall, wall, wall], opponentTeam: [{ pokemon: garchomp, types: garchomp.types, moves: [{ ...EQ, rate: 1 }] }] })
    expect(r.plans).toHaveLength(1)
    expect(r.plans[0].answers[0].duel.verdict).toBe('awful')
    expect(r.rows[0].uncountedMoves.map((m) => m.name)).toEqual(['protect'])
  })

  it('方案的成員組合不重複，每組都指出最難應付的對手由誰應對', () => {
    const ice = my(heatran, [move('ice-beam', 'ice', 'SPECIAL', 90)])
    const foes = [foe, { pokemon: garchomp, types: garchomp.types, moves: [{ ...EQ, rate: 1 }] }]
    const { plans } = analyzeMatchups({ format: 'singles', myTeam: [good, bad, ice, good, bad, ice], opponentTeam: foes })
    expect(plans.length).toBeGreaterThan(1)
    const ids = plans.map((p) => p.picks.map((r) => r.index).sort().join())
    expect(new Set(ids).size).toBe(plans.length)
    plans.forEach((p) => {
      expect(p.answers).toHaveLength(2)
      expect(p.answers[0].score).toBeLessThanOrEqual(p.answers[1].score)
      expect(p.picks).toContain(p.answers[0].row)
    })
  })

  it('首發的地震會打到隊友時列出警告，飛行屬性隊友不受影響', () => {
    const flyer = my(mon('talonflame', ['fire', 'flying'], { speed: 126 }), [move('flare-blitz', 'fire', 'PHYSICAL', 120)])
    const run = (ally) => analyzeMatchups({ format: 'doubles', myTeam: [good, ally, ally, ally], opponentTeam: [foe] }).plans[0]
    // 四隻都會地震時，不論首發是哪兩隻都會互相打到
    const fire = run(good).friendlyFire
    expect(fire).toHaveLength(2)
    expect(fire[0]).toMatchObject({ move: { name: 'earthquake' } })
    expect(fire[0].pct).toBeGreaterThan(15)
    expect(run(flyer).friendlyFire).toEqual([])
  })
})

describe('選出推薦與雙打推演', () => {
  const input = {
    format: 'doubles',
    myTeam: [my(garchomp,[EQ]), null, my(heatran,[TACKLE]), my(blissey,[TACKLE]),
      my(mon('pikachu',['electric']),[TACKLE]), my(mon('eevee',['normal']),[TACKLE])],
    opponentTeam: [my(heatran,[EQ]), my(garchomp,[TACKLE])],
  }
  it('保留原隊伍的空格索引，所有方案都用指定首發並補齊兩隻後排', () => {
    const result = analyzeMatchups({ ...input, pinned: [5,2] })
    expect(result.plans.length).toBeGreaterThan(0)
    for (const plan of result.plans) {
      expect(plan.leads.map(r => r.index)).toEqual([5,2])
      expect(plan.back).toHaveLength(2)
      expect(new Set(plan.picks).size).toBe(4)
    }
  })
  it('固定首發不能讓後排重複攜帶道具', () => {
    const myTeam = input.myTeam.filter(Boolean).slice(0,4).map((m,i) =>
      i < 2 ? m : { ...m, heldItem: { name: 'life-orb' } })
    expect(analyzeMatchups({ ...input, myTeam }).canLead([0,1])).toBe(false)
  })
  it('空格、重複成員與單打不會套用固定雙打首發', () => {
    for (const [format,pinned] of [['doubles',[1,2]],['doubles',[0,0]],['singles',[0,3]]]) {
      const result = analyzeMatchups({ ...input,format,pinned })
      expect(result.canLead(pinned)).toBe(false)
      expect(result.plans[0].leads).toHaveLength(result.leadCount)
    }
  })
})
