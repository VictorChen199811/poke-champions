/**
 * 傷害計算核心（src/utils/damageCalc.js）與 Smogon 傷害計算機（@smogon/calc）的比對工具。
 *
 * 用法（在 poke-champions-frontend 目錄）：
 *   npm i --no-save @smogon/calc
 *   node scripts/compare-damage-calc.mjs                 # 冠軍賽規則隨機比對 20000 組
 *   GEN=9 N=5000 SEED=7 node scripts/compare-damage-calc.mjs   # 改用第九世代規則
 *   node scripts/compare-damage-calc.mjs --write-golden  # 重新產生黃金測試期望值
 *   node scripts/compare-damage-calc.mjs --print-move-flags > src/data/moveFlags.js  # 重新產生招式旗標表
 *
 * 同樣的能力值分別交給兩邊計算，逐段比對 16 段亂數；
 * 已知差異（精神場地擋先制招式、進化奇石只對未完全進化者有效）會先排除。
 */
import { createRequire } from 'module'
import { writeFileSync } from 'fs'
import { fileURLToPath } from 'url'
const require = createRequire(import.meta.url)
let S
try { S = require('@smogon/calc') } catch {
  console.error('找不到 @smogon/calc，請先執行：npm i --no-save @smogon/calc')
  process.exit(1)
}
const { calculateDamage, applyTypeChangeAbility, SPECIAL_VS_DEFENSE_MOVES, RESIST_BERRIES, TYPE_BOOST_ITEMS, koChance, stealthRockDamage } =
  await import('../src/utils/damageCalc.js')
const { isContactMove, hasSecondaryEffect, isSpreadMove } = await import('../src/data/moveFlags.js')
const MOVE_FLAGS_HEADER = "/**\n * 攻擊招式的旗標（後端招式資料沒有這些欄位）。\n * 取自 Smogon 傷害計算機（@smogon/calc）的冠軍賽招式資料：\n *   c = 接觸類（flags.contact，硬爪）\n *   s = 有追加效果（secondaries，強行）\n *   p = 全體技（target 為 allAdjacent / allAdjacentFoes，雙打命中 2 個以上目標時 ×0.75）\n * 不在表內的招式代表資料未收錄，頁面會改由使用者確認。\n * 重新產生：node scripts/compare-damage-calc.mjs --print-move-flags > src/data/moveFlags.js\n */\n"
const MOVE_FLAGS_FOOTER = "\n/** 招式是否收錄在旗標表內 */\nexport function hasMoveFlags(slug) {\n  return Object.prototype.hasOwnProperty.call(MOVE_FLAGS, slug)\n}\nexport function isContactMove(slug) {\n  return hasMoveFlags(slug) && MOVE_FLAGS[slug].includes('c')\n}\nexport function hasSecondaryEffect(slug) {\n  return hasMoveFlags(slug) && MOVE_FLAGS[slug].includes('s')\n}\nexport function isSpreadMove(slug) {\n  return hasMoveFlags(slug) && MOVE_FLAGS[slug].includes('p')\n}\n"
const moveSlugOf = (name) => name.toLowerCase().replace(/['.]/g, '').replace(/ /g, '-')
const gen = S.Generations.get(Number(process.env.GEN ?? 0))
const CH = gen.num === 0

let seed = Number(process.env.SEED || 1)
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const pick = (a) => a[Math.floor(rnd() * a.length)]

const SPECIES0 = ['Garchomp', 'Sylveon', 'Dragonite', 'Azumarill', 'Kingambit', 'Rillaboom', 'Incineroar',
  'Porygon2', 'Snorlax', 'Rotom-Wash', 'Tyranitar', 'Corviknight', 'Abomasnow', 'Talonflame', 'Gengar',
  'Primarina', 'Excadrill', 'Chansey', 'Glimmora', 'Aerodactyl', 'Kommo-o', 'Hydreigon', 'Feraligatr-Mega', 'Meganium-Mega']
const SPECIES = SPECIES0.filter((n) => gen.species.get(S.toID(n)))
const MOVES = ['Earthquake', 'Rock Slide', 'Heat Wave', 'Hyper Voice', 'Body Slam', 'Extreme Speed',
  'Psyshock', 'Moonblast', 'Close Combat', 'Flare Blitz', 'Draco Meteor', 'Thunderbolt', 'Energy Ball',
  'Hydro Pump', 'Iron Head', 'Bullet Punch', 'Mach Punch', 'Ice Shard', 'Dazzling Gleam', 'Dragon Claw',
  'Shadow Ball', 'Waterfall', 'Wood Hammer', 'Bulldoze', 'Ice Beam', 'Quick Attack',
  'Blizzard', 'Surf', 'Discharge', 'Psychic', 'Outrage', 'Rock Blast'.replace('Rock Blast', 'Stone Edge'),
  'Fake Out', 'Thunder Punch', 'Psystrike', 'Wild Charge', 'Aqua Jet', 'Leaf Blade'].filter((n) => gen.moves.get(S.toID(n)))
const ATK_AB = { hugePower: 'Huge Power', adaptability: 'Adaptability', technician: 'Technician',
  toughClaws: 'Tough Claws', sheerForce: 'Sheer Force', pixilate: 'Pixilate', refrigerate: 'Refrigerate',
  aerilate: 'Aerilate', ...(CH ? { dragonize: 'Dragonize' } : {}) }
const DEF_AB = { multiscale: 'Multiscale', furCoat: 'Fur Coat', solidRock: 'Solid Rock',
  thickFat: 'Thick Fat', levitate: 'Levitate', ripen: 'Ripen', ...(CH ? {} : { iceScales: 'Ice Scales' }) }
const slugToName = (slug) => (slug === 'never-melt-ice' ? 'Never-Melt Ice'
  : slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' '))
const TYPE_ITEMS = Object.fromEntries(TYPE_BOOST_ITEMS.map((i) => [i.id, slugToName(i.id)]))
const ATK_IT = CH ? { lifeOrb: 'Life Orb', expertBelt: 'Expert Belt', ...TYPE_ITEMS } : { lifeOrb: 'Life Orb', choiceBand: 'Choice Band', choiceSpecs: 'Choice Specs', expertBelt: 'Expert Belt', ...TYPE_ITEMS }
const BERRIES = Object.fromEntries(RESIST_BERRIES.map((b) => [b.id, b.id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')]))
const DEF_IT = CH ? BERRIES : { assaultVest: 'Assault Vest', eviolite: 'Eviolite', ...BERRIES }
const WEATHER = { sun: 'Sun', rain: 'Rain', sand: 'Sand', snow: 'Snow' }
const TERRAIN = { electric: 'Electric', grassy: 'Grassy', psychic: 'Psychic', misty: 'Misty' }
const SCREEN = { reflect: 'isReflect', lightScreen: 'isLightScreen', auroraVeil: 'isAuroraVeil' }
const maybe = (obj, p = 0.4) => (rnd() < p && Object.keys(obj).length ? pick(Object.keys(obj)) : null)

function typeEff(moveType, defTypes) {
  let m = 1
  for (const t of defTypes) m *= gen.types.get(S.toID(moveType)).effectiveness[t]
  return m
}

function writeGolden() {
  const g = S.Generations.get(0)
  const P = (n, o) => new S.Pokemon(g, n, { level: 50, ...o })
  const cases = [
    { name: '烈咬陸鯊 地震 → 熾焰咆哮虎（雙打全體技）', a: ['Garchomp', { evs: { atk: 32 } }], d: ['Incineroar', { evs: { hp: 32, def: 2 } }], m: 'Earthquake', f: { gameType: 'Doubles' }, x: { spread: true, doubleScreen: true } },
    { name: '仙子伊布 妖精皮膚巨聲 → 烈咬陸鯊', a: ['Sylveon', { ability: 'Pixilate', evs: { spa: 32 } }], d: ['Garchomp', {}], m: 'Hyper Voice', x: { atkAbility: 'pixilate' } },
    { name: 'Mega 大力鱷 Dragonize 泰山壓頂 → 烈咬陸鯊', a: ['Feraligatr-Mega', { ability: 'Dragonize', evs: { atk: 32 } }], d: ['Garchomp', { evs: { hp: 32 } }], m: 'Body Slam', x: { atkAbility: 'dragonize', abilityConditionMet: true } },
    { name: '晴天 生命寶珠 熱風 擊中要害 → 堅硬岩石班基拉斯', a: ['Charizard', { item: 'Life Orb', evs: { spa: 32 } }], d: ['Tyranitar', { ability: 'Solid Rock' }], m: 'Heat Wave', crit: true, f: { weather: 'Sun' }, x: { atkItem: 'lifeOrb', defAbility: 'solidRock', crit: true, weather: 'sun' } },
    { name: '沙暴下岩石特防 ×1.5 水炮 → 班基拉斯', a: ['Primarina', { evs: { spa: 32 } }], d: ['Tyranitar', { evs: { hp: 32, spd: 32 } }], m: 'Hydro Pump', f: { weather: 'Sand' }, x: { weather: 'sand' } },
    { name: '精神衝擊打物防，吃反射壁 → 烈咬陸鯊', a: ['Gengar', { evs: { spa: 32 } }], d: ['Garchomp', { evs: { def: 32 } }], m: 'Psyshock', f: { defenderSide: { isReflect: true } }, x: { screen: 'reflect' } },
    { name: '燒傷 + 攻擊 -1 + 雙打反射壁 鐵頭 → 鋼鎧鴉', a: ['Kingambit', { status: 'brn', boosts: { atk: -1 }, evs: { atk: 32 } }], d: ['Corviknight', {}], m: 'Iron Head', f: { gameType: 'Doubles', defenderSide: { isReflect: true } }, x: { burned: true, atkRank: -1, screen: 'reflect', doubleScreen: true } },
    { name: '技術高手 子彈拳 → 多重鱗片快龍', a: ['Scizor', { ability: 'Technician', evs: { atk: 32 } }], d: ['Dragonite', { ability: 'Multiscale' }], m: 'Bullet Punch', x: { atkAbility: 'technician', defAbility: 'multiscale' } },
    { name: '青草場地 地震威力減半 → 轟擂金剛猩', a: ['Garchomp', { evs: { atk: 32 } }], d: ['Rillaboom', { evs: { hp: 32 } }], m: 'Earthquake', f: { terrain: 'Grassy' }, x: { terrain: 'grassy' } },
    { name: '電氣場地 飄浮的攻擊方不加成 → 鋼鎧鴉', a: ['Rotom-Wash', { evs: { spa: 32 } }], d: ['Corviknight', {}], m: 'Thunderbolt', f: { terrain: 'Electric' }, x: { terrain: 'electric' } },
    { name: '特攻 +2 達人帶 冰凍光束 → 厚脂肪烈咬陸鯊（4 倍）', a: ['Primarina', { item: 'Expert Belt', boosts: { spa: 2 }, evs: { spa: 32 } }], d: ['Garchomp', { ability: 'Thick Fat', evs: { hp: 32, spd: 32 } }], m: 'Ice Beam', x: { atkItem: 'expertBelt', atkRank: 2, defAbility: 'thickFat' } },
    { name: '半減果：巧可果擋效果絕佳的火招式 → 鋼鎧鴉', a: ['Charizard', { evs: { spa: 32 } }], d: ['Corviknight', { item: 'Occa Berry' }], m: 'Heat Wave', x: { defItem: 'occa-berry' } },
  { name: '半減果＋熟成 ×0.25 → 鋼鎧鴉', a: ['Charizard', { evs: { spa: 32 } }], d: ['Corviknight', { item: 'Occa Berry', ability: 'Ripen' }], m: 'Heat Wave', x: { defItem: 'occa-berry', defAbility: 'ripen' } },
  { name: '半減果：不是效果絕佳時不發動', a: ['Charizard', { evs: { spa: 32 } }], d: ['Garchomp', { item: 'Occa Berry' }], m: 'Heat Wave', x: { defItem: 'occa-berry' } },
  { name: '燈漿果：一般招式不論相剋都 ×0.5', a: ['Snorlax', { evs: { atk: 32 } }], d: ['Garchomp', { item: 'Chilan Berry' }], m: 'Body Slam', x: { defItem: 'chilan-berry' } },
  { name: '妖精皮膚巨聲轉成妖精屬性 → 洛玫果發動', a: ['Sylveon', { ability: 'Pixilate', evs: { spa: 32 } }], d: ['Garchomp', { item: 'Roseli Berry' }], m: 'Hyper Voice', x: { atkAbility: 'pixilate', defItem: 'roseli-berry' } },
  { name: '屬性強化道具：木炭 熱風 → 烈咬陸鯊', a: ['Charizard', { item: 'Charcoal', evs: { spa: 32 } }], d: ['Garchomp', {}], m: 'Heat Wave', x: { atkItem: 'charcoal' } },
  { name: '妖精皮膚巨聲已轉成妖精屬性，絲綢圍巾不加成', a: ['Sylveon', { ability: 'Pixilate', item: 'Silk Scarf', evs: { spa: 32 } }], d: ['Garchomp', {}], m: 'Hyper Voice', x: { atkAbility: 'pixilate', atkItem: 'silk-scarf' } },
  { name: '妖精皮膚巨聲＋妖精之羽 一起串接威力修正', a: ['Sylveon', { ability: 'Pixilate', item: 'Fairy Feather', evs: { spa: 32 } }], d: ['Garchomp', {}], m: 'Hyper Voice', x: { atkAbility: 'pixilate', atkItem: 'fairy-feather' } },
  { name: '技術高手＋金屬膜 子彈拳 → 多重鱗片快龍', a: ['Scizor', { ability: 'Technician', item: 'Metal Coat', evs: { atk: 32 } }], d: ['Dragonite', { ability: 'Multiscale' }], m: 'Bullet Punch', x: { atkAbility: 'technician', atkItem: 'metal-coat', defAbility: 'multiscale' } },
  { name: '電氣場地＋磁鐵 十萬伏特 → 鋼鎧鴉', a: ['Raichu', { item: 'Magnet', evs: { spa: 32 } }], d: ['Corviknight', {}], m: 'Thunderbolt', f: { terrain: 'Electric' }, x: { atkItem: 'magnet', terrain: 'electric' } },
  { name: '雙打：幫助 + 全體技 岩崩 → 噴火龍', a: ['Tyranitar', { evs: { atk: 32 } }], d: ['Charizard', {}], m: 'Rock Slide', f: { gameType: 'Doubles', attackerSide: { isHelpingHand: true } }, x: { helpingHand: true, spread: true, doubleScreen: true } },
  { name: '雙打：友情防守 + 雙打光牆 + 全體技 熱風 → 鋼鎧鴉', a: ['Charizard', { evs: { spa: 32 } }], d: ['Corviknight', { evs: { hp: 32, spd: 32 } }], m: 'Heat Wave', f: { gameType: 'Doubles', defenderSide: { isFriendGuard: true, isLightScreen: true } }, x: { friendGuard: true, screen: 'lightScreen', doubleScreen: true, spread: true } },
  { name: '雙打：幫助 + 電氣場地 + 磁鐵（威力修正串接） → 鋼鎧鴉', a: ['Raichu', { item: 'Magnet', evs: { spa: 32 } }], d: ['Corviknight', { ability: 'Pressure' }], m: 'Thunderbolt', f: { gameType: 'Doubles', terrain: 'Electric', attackerSide: { isHelpingHand: true } }, x: { helpingHand: true, terrain: 'electric', atkItem: 'magnet', doubleScreen: true } },
  { name: '擊中要害無視防禦方 +2 鐵頭 → 鋼鎧鴉', a: ['Kingambit', { evs: { atk: 32 } }], d: ['Corviknight', { boosts: { def: 2 } }], m: 'Iron Head', crit: true, x: { crit: true, defRank: 2 } },
  ]
  const out = []
  for (const c of cases) {
    const A = P(...c.a), D = P(...c.d)
    const mv = new S.Move(g, c.m, { isCrit: !!c.crit })
    const r = S.calculate(g, A, D, mv, new S.Field(c.f || {}))
    const raw = g.moves.get(S.toID(c.m))
    const isPhysical = raw.category === 'Physical'
    const usesDefense = isPhysical || ['psyshock', 'psystrike', 'secretsword'].includes(raw.id)
    const at = A.types.map((t) => t.toLowerCase()), dt = D.types.map((t) => t.toLowerCase())
    const moveType = r.move.type.toLowerCase()
    let eff = 1; for (const t of D.types) eff *= g.types.get(S.toID(moveType)).effectiveness[t]
    out.push({
      name: c.name,
      input: {
        power: raw.basePower, attack: A.rawStats[isPhysical ? 'atk' : 'spa'], defense: D.rawStats[usesDefense ? 'def' : 'spd'],
        moveType, moveSlug: raw.name.toLowerCase().replace(/ /g, '-'), typeMult: eff,
        isStab: at.includes(moveType), isPhysical, usesDefense,
        ateBoost: r.move.type !== raw.type,
        attackerGrounded: !at.includes('flying') && !A.hasAbility('Levitate'),
        defenderGrounded: !dt.includes('flying') && !D.hasAbility('Levitate'),
        defenderTypes: dt, ...c.x,
      },
      rolls: r.damage,
    })
  }
    const file = fileURLToPath(new URL('../src/utils/__tests__/fixtures/damageCalc.golden.json', import.meta.url))
    const body = { _comment: '由 @smogon/calc 的冠軍賽規則（Generations.get(0)）產生的 16 段亂數，用來比對 calculateDamage。重新產生：node scripts/compare-damage-calc.mjs --write-golden', cases: out }
    writeFileSync(file, JSON.stringify(body, null, 2) + '\n')
    console.log(`已寫入 ${out.length} 組到 ${file}`)
}

if (process.argv.includes('--write-golden')) { writeGolden(); process.exit(0) }
if (process.argv.includes('--print-move-flags')) {
  // 產生 src/data/moveFlags.js（c = 接觸類、s = 有追加效果、p = 全體技）
  const moves = [...S.Generations.get(0).moves]
    .filter((m) => m.category !== 'Status' && m.name !== '(No Move)')
    .map((m) => {
      let f = ''
      if (m.flags?.contact) f += 'c'
      if (m.secondaries) f += 's'
      if (['allAdjacent', 'allAdjacentFoes'].includes(m.target)) f += 'p'
      return [moveSlugOf(m.name), f]
    })
    .sort((x, y) => (x[0] < y[0] ? -1 : 1))
  process.stdout.write(MOVE_FLAGS_HEADER + 'export const MOVE_FLAGS = {\n'
    + moves.map(([k, f]) => `  '${k}': '${f}',`).join('\n') + '\n}\n' + MOVE_FLAGS_FOOTER)
  process.exit(0)
}

const N = Number(process.env.N || 20000)
let ok = 0
let koChecked = 0
const koBad = []
const bad = []
for (let i = 0; i < N; i++) {
  const sc = {
    atk: pick(SPECIES), def: pick(SPECIES), move: pick(MOVES),
    atkAbility: maybe(ATK_AB), defAbility: maybe(DEF_AB),
    atkItem: maybe(ATK_IT), defItem: maybe(DEF_IT),
    weather: maybe(WEATHER), terrain: maybe(TERRAIN), screen: maybe(SCREEN, 0.3),
    doubles: rnd() < 0.5, crit: rnd() < 0.2, burned: rnd() < 0.15,
    helpingHand: rnd() < 0.3, friendGuard: rnd() < 0.3, stealthRock: rnd() < 0.2,
    atkRank: rnd() < 0.3 ? Math.floor(rnd() * 13) - 6 : 0,
    defRank: rnd() < 0.3 ? Math.floor(rnd() * 13) - 6 : 0,
    evA: CH ? pick([0, 2, 17, 32]) : pick([0, 4, 252]), evD: CH ? pick([0, 5, 32]) : pick([0, 4, 252]), evH: CH ? pick([0, 32]) : pick([0, 252]),
  }
  if (sc.defItem === 'eviolite' && !['Porygon2', 'Chansey'].includes(sc.def)) sc.def = pick(['Porygon2', 'Chansey'])
  const A = new S.Pokemon(gen, sc.atk, {
    level: 50, ability: sc.atkAbility ? ATK_AB[sc.atkAbility] : 'Pressure', item: sc.atkItem ? ATK_IT[sc.atkItem] : undefined,
    evs: { atk: sc.evA, spa: sc.evA }, boosts: { atk: sc.atkRank, spa: sc.atkRank }, status: sc.burned ? 'brn' : '',
  })
  const D = new S.Pokemon(gen, sc.def, {
    level: 50, ability: sc.defAbility ? DEF_AB[sc.defAbility] : 'Pressure', item: sc.defItem ? DEF_IT[sc.defItem] : undefined,
    evs: { hp: sc.evH, def: sc.evD, spd: sc.evD }, boosts: { def: sc.defRank, spd: sc.defRank },
  })
  const mv = new S.Move(gen, sc.move, { isCrit: sc.crit })
  const field = new S.Field({
    gameType: sc.doubles ? 'Doubles' : 'Singles',
    weather: sc.weather ? WEATHER[sc.weather] : undefined,
    terrain: sc.terrain ? TERRAIN[sc.terrain] : undefined,
    attackerSide: { isHelpingHand: sc.doubles && sc.helpingHand },
    defenderSide: { ...(sc.screen ? { [SCREEN[sc.screen]]: true } : {}), isFriendGuard: sc.doubles && sc.friendGuard, isSR: sc.stealthRock },
  })
  const rawMv = gen.moves.get(S.toID(sc.move))
  if (sc.terrain === 'psychic' && rawMv.priority > 0) continue
  let ref
  try { ref = S.calculate(gen, A, D, mv, field) } catch (e) { continue }
  let refRolls = ref.damage
  if (typeof refRolls === 'number') refRolls = Array(16).fill(refRolls)

  // ── 我們的計算 ──
  const raw = gen.moves.get(S.toID(sc.move))
  const isPhysical = raw.category === 'Physical'
  const usesDefense = isPhysical || SPECIAL_VS_DEFENSE_MOVES.includes(raw.name.toLowerCase().replace(/ /g, '-'))
  const atkKey = isPhysical ? 'atk' : 'spa'
  const defKey = usesDefense ? 'def' : 'spd'
  const { type: moveType, ateBoost } = applyTypeChangeAbility(raw.type.toLowerCase(), sc.atkAbility)
  const atkTypes = A.types.map((t) => t.toLowerCase())
  const defTypes = D.types.map((t) => t.toLowerCase())
  // 與頁面相同：由 src/data/moveFlags.js 判斷接觸、追加效果、全體技
  const slug = moveSlugOf(raw.name)
  const cond = sc.atkAbility === 'toughClaws' ? isContactMove(slug) : sc.atkAbility === 'sheerForce' ? hasSecondaryEffect(slug) : true
  const spreadMove = isSpreadMove(slug)
  const mine = calculateDamage({
    level: 50, power: raw.basePower, attack: A.rawStats[atkKey], defense: D.rawStats[defKey],
    moveType, moveSlug: raw.name.toLowerCase().replace(/ /g, '-'), typeMult: typeEff(moveType, D.types),
    isStab: atkTypes.includes(moveType), isPhysical, usesDefense,
    atkAbility: sc.atkAbility, abilityConditionMet: cond, ateBoost,
    defAbility: sc.defAbility, atkItem: sc.atkItem, defItem: sc.defItem,
    atkRank: sc.atkRank, defRank: sc.defRank, crit: sc.crit, burned: sc.burned,
    weather: sc.weather, terrain: sc.terrain, screen: sc.screen,
    doubleScreen: sc.doubles, spread: sc.doubles && spreadMove,
    helpingHand: sc.doubles && sc.helpingHand, friendGuard: sc.doubles && sc.friendGuard,
    defenderFullHp: !sc.stealthRock,
    attackerGrounded: !atkTypes.includes('flying'),
    defenderGrounded: !defTypes.includes('flying') && sc.defAbility !== 'levitate',
    defenderTypes: defTypes,
  })
  let same = mine && refRolls.length === 16 && mine.rolls.every((r, k) => r === refRolls[k])
  // 擊倒判定：排除 Smogon 會計入回合結束效果的情境（沙暴傷害、青草場地回復）
  if (same && !mine.immune && sc.weather !== 'sand' && sc.terrain !== 'grassy') {
    const hp = D.maxHP() - (sc.stealthRock ? stealthRockDamage(D.maxHP(), defTypes) : 0)
    const k = koChance(mine.rolls, mine.rolls, hp)
    const rk = ref.kochance(false)
    const refBeyond = !rk.n || rk.n > 4
    const ok = k && (k.beyond ? refBeyond : (k.hits === rk.n && Math.abs(k.chance - rk.chance) < 1e-9))
    koChecked++
    if (!ok) { same = false; koBad.push({ sc, mine: k, ref: { n: rk.n, chance: rk.chance, text: rk.text } }) }
  }
  if (same) ok++
  else bad.push({ sc, mine: mine?.rolls?.join(','), ref: refRolls.join(','), A: mine?.A, D: mine?.D, bp: mine?.power })
}
console.log(`match ${ok}/${ok + bad.length}（擊倒判定比對 ${koChecked} 組，不一致 ${koBad.length} 組）`)
for (const b of koBad.slice(0, 3)) console.log('KO', JSON.stringify(b))
const tag = (b) => Object.entries(b.sc).filter(([k, v]) => v && !['atk', 'def', 'move', 'evA', 'evD', 'evH'].includes(k)).map(([k, v]) => `${k}=${v}`).join(' ')
const counts = {}
for (const b of bad) for (const t of tag(b).split(' ')) counts[t] = (counts[t] || 0) + 1
console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 25))
for (const b of bad.slice(0, Number(process.env.SHOW || 6))) console.log(JSON.stringify(b))
