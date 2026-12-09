import { describe, it, expect } from 'vitest'
import {
  calculateDamage, applyTypeChangeAbility, applyRank, applyMod, chainMods, pokeRound,
  koChance, formatKoPercent, stealthRockDamage,
  SPECIAL_VS_DEFENSE_MOVES,
} from '../damageCalc.js'

const phys = {
  power: 90, attack: 182, defense: 120, moveType: 'dragon', typeMult: 1,
  isStab: false, isPhysical: true,
}

describe('取整工具', () => {
  it('五捨六入：剛好 .5 捨去，超過 .5 才進位', () => {
    expect(pokeRound(10.5)).toBe(10)
    expect(pokeRound(10.51)).toBe(11)
  })
  it('串接倍率以 4096 為基準', () => {
    expect(chainMods([])).toBe(4096)
    expect(chainMods([6144, 6144])).toBe(9216)
    expect(applyMod(156, 5324)).toBe(203)
  })
  it('能力等級：正等級乘、負等級除後捨去', () => {
    expect(applyRank(150, 1)).toBe(225)
    expect(applyRank(150, -1)).toBe(100)
    expect(applyRank(150, -2)).toBe(75)
    expect(applyRank(151, 6)).toBe(604)
  })
})

describe('calculateDamage：取整順序', () => {
  it('手算範例：威力 90、攻 182、防 120、本系、效果絕佳、生命寶珠 → 203～242', () => {
    // 基礎：floor(floor(22×90×182 / 120) / 50) + 2 = 62
    // 亂數 85：floor(62×0.85)=52 → 本系 78 → ×2 = 156 → 寶珠 156×5324/4096=202.77 → 203
    // 亂數 100：62 → 93 → 186 → 241.76 → 242
    const r = calculateDamage({ ...phys, isStab: true, typeMult: 2, atkItem: 'life-orb' })
    expect(r.base).toBe(62)
    expect(r.rolls).toHaveLength(16)
    expect(r.min).toBe(203)
    expect(r.max).toBe(242)
    for (let i = 1; i < 16; i++) expect(r.rolls[i]).toBeGreaterThanOrEqual(r.rolls[i - 1])
  })

  it('全體技 ×0.75 在亂數前套用', () => {
    const plain = calculateDamage(phys)
    const spread = calculateDamage({ ...phys, spread: true })
    expect(spread.max).toBe(applyMod(plain.base, 3072))
  })

  it('最少 1 點傷害', () => {
    const r = calculateDamage({ ...phys, power: 10, attack: 5, defense: 300, typeMult: 0.25 })
    expect(r.min).toBe(1)
    expect(r.immune).toBeUndefined()
  })
})

describe('免疫', () => {
  it('屬性免疫（×0）時傷害為 0，並標記 immune', () => {
    const r = calculateDamage({ ...phys, typeMult: 0 })
    expect(r).toMatchObject({ min: 0, max: 0, immune: true })
  })
  it('飄浮讓地面招式無效，其他屬性照常', () => {
    expect(calculateDamage({ ...phys, moveType: 'ground', typeMult: 2, defAbility: 'levitate' }).immune).toBe(true)
    expect(calculateDamage({ ...phys, moveType: 'rock', typeMult: 2, defAbility: 'levitate' }).max).toBeGreaterThan(0)
  })
})

describe('壁與擊中要害', () => {
  it('反射壁讓物理傷害約減半', () => {
    const plain = calculateDamage(phys)
    const wall = calculateDamage({ ...phys, screen: 'reflect' })
    expect(wall.max).toBe(applyMod(plain.max, 2048))
  })
  it('雙打壁為 ×2732/4096', () => {
    const plain = calculateDamage(phys)
    const wall = calculateDamage({ ...phys, screen: 'reflect', doubleScreen: true })
    expect(wall.max).toBe(applyMod(plain.max, 2732))
  })
  it('光牆不影響物理招式', () => {
    expect(calculateDamage({ ...phys, screen: 'lightScreen' }).max).toBe(calculateDamage(phys).max)
  })
  it('擊中要害時無視壁、攻擊方負等級與防禦方正等級', () => {
    const crit = calculateDamage({ ...phys, crit: true })
    expect(calculateDamage({ ...phys, crit: true, screen: 'auroraVeil', doubleScreen: true }).max).toBe(crit.max)
    expect(calculateDamage({ ...phys, crit: true, atkRank: -2, defRank: 2 }).max).toBe(crit.max)
    expect(crit.max).toBe(Math.floor(calculateDamage(phys).base * 1.5))
  })
})

describe('~皮膚系特性', () => {
  it('只有一般屬性招式會轉換屬性並 ×1.2', () => {
    expect(applyTypeChangeAbility('normal', 'pixilate')).toEqual({ type: 'fairy', ateBoost: true })
    expect(applyTypeChangeAbility('normal', 'dragonize')).toEqual({ type: 'dragon', ateBoost: true })
    expect(applyTypeChangeAbility('fire', 'pixilate')).toEqual({ type: 'fire', ateBoost: false })
    expect(applyTypeChangeAbility('normal', null)).toEqual({ type: 'normal', ateBoost: false })
  })
  it('轉換後威力 90 → 108', () => {
    expect(calculateDamage({ ...phys, ateBoost: true }).power).toBe(108)
  })
})

describe('條件式特性', () => {
  it('強行、硬爪只在條件成立時加成', () => {
    expect(calculateDamage({ ...phys, atkAbility: 'sheer-force', abilityConditionMet: true }).power).toBe(117)
    expect(calculateDamage({ ...phys, atkAbility: 'sheer-force', abilityConditionMet: false }).power).toBe(90)
    expect(calculateDamage({ ...phys, atkAbility: 'tough-claws', abilityConditionMet: false }).power).toBe(90)
  })
  it('技術高手只對威力 60 以下有效', () => {
    expect(calculateDamage({ ...phys, power: 60, atkAbility: 'technician' }).power).toBe(90)
    expect(calculateDamage({ ...phys, power: 65, atkAbility: 'technician' }).power).toBe(65)
  })
  it('大力士只加物理攻擊', () => {
    expect(calculateDamage({ ...phys, atkAbility: 'huge-power' }).A).toBe(364)
    expect(calculateDamage({ ...phys, isPhysical: false, usesDefense: false, atkAbility: 'huge-power' }).A).toBe(182)
  })
})

describe('天候', () => {
  it('沙暴：岩石屬性特防 ×1.5，物理招式不受影響', () => {
    const special = { ...phys, isPhysical: false, usesDefense: false, defenderTypes: ['rock'] }
    expect(calculateDamage({ ...special, weather: 'sand' }).D).toBe(180)
    expect(calculateDamage({ ...phys, weather: 'sand', defenderTypes: ['rock'] }).D).toBe(120)
  })
  it('雪天：冰屬性物防 ×1.5', () => {
    expect(calculateDamage({ ...phys, weather: 'snow', defenderTypes: ['ice'] }).D).toBe(180)
  })
  it('晴天火 ×1.5、水 ×0.5', () => {
    const base = calculateDamage({ ...phys, moveType: 'fire' }).base
    expect(calculateDamage({ ...phys, moveType: 'fire', weather: 'sun' }).max).toBe(applyMod(base, 6144))
    expect(calculateDamage({ ...phys, moveType: 'water', weather: 'sun' }).max).toBe(applyMod(base, 2048))
  })
})

describe('場地與是否在地面', () => {
  it('攻擊方不在地面時不吃場地加成', () => {
    const elec = { ...phys, moveType: 'electric', terrain: 'electric' }
    expect(calculateDamage({ ...elec, attackerGrounded: true }).power).toBe(117)
    expect(calculateDamage({ ...elec, attackerGrounded: false }).power).toBe(90)
  })
  it('薄霧場地只減半打在地面目標的龍招式', () => {
    const dragon = { ...phys, moveType: 'dragon', terrain: 'misty' }
    expect(calculateDamage({ ...dragon, defenderGrounded: true }).power).toBe(45)
    expect(calculateDamage({ ...dragon, defenderGrounded: false }).power).toBe(90)
  })
  it('青草場地讓地震威力減半', () => {
    const eq = { ...phys, power: 100, moveType: 'ground', moveSlug: 'earthquake', terrain: 'grassy' }
    expect(calculateDamage(eq).power).toBe(50)
    expect(calculateDamage({ ...eq, moveSlug: 'high-horsepower' }).power).toBe(100)
  })
})

describe('精神衝擊類與燒傷', () => {
  it('精神衝擊列在「特殊招式打物防」清單', () => {
    expect(SPECIAL_VS_DEFENSE_MOVES).toContain('psyshock')
  })
  it('特殊招式打物防時，突擊背心不加成、毛皮大衣加成', () => {
    const psy = { ...phys, isPhysical: false, usesDefense: true }
    expect(calculateDamage({ ...psy, defItem: 'assault-vest' }).D).toBe(120)
    expect(calculateDamage({ ...psy, defAbility: 'fur-coat' }).D).toBe(240)
  })
  it('燒傷只讓物理招式減半', () => {
    const plain = calculateDamage(phys)
    expect(calculateDamage({ ...phys, burned: true }).max).toBe(applyMod(plain.max, 2048))
    const special = { ...phys, isPhysical: false, usesDefense: false }
    expect(calculateDamage({ ...special, burned: true }).max).toBe(calculateDamage(special).max)
  })
})

describe('擊倒判定 koChance', () => {
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

  it('最低傷害就超過 HP：確定一擊', () => {
    expect(koChance(range(100, 115), null, 100)).toEqual({ hits: 1, chance: 1 })
  })
  it('16 段中有 8 段達到 HP：亂數一擊 50%', () => {
    expect(koChance(range(85, 100), null, 93)).toEqual({ hits: 1, chance: 0.5 })
  })
  it('兩擊機率與暴力窮舉一致', () => {
    const rolls = range(40, 55)
    let hit = 0
    for (const a of rolls) for (const b of rolls) if (a + b >= 100) hit++
    const r = koChance(rolls, null, 100)
    expect(r.hits).toBe(2)
    expect(r.chance).toBeCloseTo(hit / 256, 12)
  })
  it('第二擊之後傷害不同（半減果已吃掉）', () => {
    expect(koChance(Array(16).fill(50), Array(16).fill(100), 150)).toEqual({ hits: 2, chance: 1 })
    expect(koChance(Array(16).fill(50), null, 150)).toEqual({ hits: 3, chance: 1 })
  })
  it('4 擊內無法擊倒時回報需要 5 擊以上', () => {
    expect(koChance(Array(16).fill(10), null, 100)).toEqual({ hits: 5, beyond: true })
  })
  it('免疫（全部 0）不做判定', () => {
    expect(koChance(Array(16).fill(0), null, 100)).toBeNull()
  })
  it('百分比顯示限制在 0.1～99.9', () => {
    expect(formatKoPercent(0.375)).toBe(37.5)
    expect(formatKoPercent(0.00001)).toBe(0.1)
    expect(formatKoPercent(0.99999)).toBe(99.9)
  })
})

describe('隱形岩與多重鱗片', () => {
  it('隱形岩依岩石屬性相剋計算（火屬性 ×2）', () => {
    expect(stealthRockDamage(160, ['fire'])).toBe(40)
    expect(stealthRockDamage(160, ['fire', 'flying'])).toBe(80)
    expect(stealthRockDamage(160, ['ground', 'steel'])).toBe(5)
    expect(stealthRockDamage(160, ['water'])).toBe(20)
  })
  it('多重鱗片只在滿 HP 時減半', () => {
    const full = calculateDamage({ ...phys, defAbility: 'multiscale' })
    const hurt = calculateDamage({ ...phys, defAbility: 'multiscale', defenderFullHp: false })
    expect(hurt.max).toBe(calculateDamage(phys).max)
    expect(full.max).toBe(applyMod(hurt.max, 2048))
  })
})
