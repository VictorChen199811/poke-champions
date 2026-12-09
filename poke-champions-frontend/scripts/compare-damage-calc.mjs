/**
 * 傷害計算（src/utils/damageScenario.js → damageCalc.js）與 Smogon 傷害計算機（@smogon/calc）冠軍賽規則的比對工具。
 *
 * 用法（在 poke-champions-frontend 目錄）：
 *   npm i --no-save @smogon/calc
 *   node scripts/compare-damage-calc.mjs                 # 隨機比對 20000 組（全部冠軍賽攻擊招式）
 *   N=5000 SEED=7 node scripts/compare-damage-calc.mjs
 *   node scripts/compare-damage-calc.mjs --write-golden     # 重新產生 calculateDamage 的黃金測試期望值
 *   node scripts/compare-damage-calc.mjs --write-scenarios  # 重新產生 calcScenario 的黃金測試（每招最多 2 組）
 *
 * 同樣的寶可夢、特性、道具、場地分別交給兩邊計算，逐次命中、逐段比對 16 段亂數，並比對擊倒機率。
 * 下列情境 Smogon 沒有實作或刻意與遊戲不同，會先排除：
 *   報仇等「條件成立威力 ×2」的開關、憤怒之拳、殘影、超級牙（Smogon 不處理）；
 *   親子愛搭配半減果（Smogon 讓第二擊也吃半減果）；回合結束效果（沙暴、青草場地、束縛、鹽醃）下的擊倒機率；
 *   持有節拍器時的擊倒機率（Smogon 的 kochance 在設定連續使用次數時會回傳「無法擊倒」）。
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
const { RESIST_BERRIES, TYPE_BOOST_ITEMS, DAMAGE_ABILITIES, ABILITY_TOGGLES } = await import('../src/utils/damageCalc.js')
const { calcScenario, MOVE_CONDITIONS } = await import('../src/utils/damageScenario.js')
const gen = S.Generations.get(0)
const slugOf = (name) => name.toLowerCase().replace(/['.]/g, '').replace(/ /g, '-')
const nameOf = (slug) => slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
  .replace('Never Melt Ice', 'Never-Melt Ice')

let seed = Number(process.env.SEED || 1)
// mulberry32（32 位元整數運算，避免浮點數溢位造成短週期）
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = (a) => a[Math.floor(rnd() * a.length)]
const maybe = (a, p = 0.4) => (rnd() < p ? pick(a) : null)

const SPECIES = ['Garchomp', 'Sylveon', 'Dragonite', 'Azumarill', 'Kingambit', 'Rillaboom', 'Incineroar',
  'Porygon2', 'Snorlax', 'Rotom-Wash', 'Tyranitar', 'Corviknight', 'Abomasnow', 'Talonflame', 'Gengar',
  'Primarina', 'Excadrill', 'Chansey', 'Glimmora', 'Aerodactyl', 'Kommo-o', 'Hydreigon', 'Feraligatr-Mega',
  'Meganium-Mega', 'Pikachu', 'Kangaskhan-Mega', 'Gholdengo', 'Amoonguss', 'Whimsicott', 'Pelipper',
  'Torkoal', 'Scizor', 'Lucario', 'Aegislash', 'Dragapult', 'Tauros-Paldea-Combat', 'Morpeko', 'Garganacl',
].filter((n) => gen.species.get(S.toID(n)))
const MOVES = [...gen.moves].filter((m) => m.category && m.category !== 'Status' && m.type && m.name !== '(No Move)' && m.basePower >= 0)
  .map((m) => m.name)
  .filter((n) => !['Rage Fist', 'Last Respects', 'Super Fang', 'Fling', 'Beat Up', 'Spit Up', 'Counter',
    'Mirror Coat', 'Metal Burst', 'Comeuppance', 'Endeavor', 'Fissure', 'Sheer Cold', 'Guillotine', 'Horn Drill', 'Pain Split', 'Struggle', 'Natural Gift', 'Present'].includes(n))
const ATK_AB = Object.keys(DAMAGE_ABILITIES).filter((k) => DAMAGE_ABILITIES[k] !== 'defender' && gen.abilities.get(S.toID(k)))
const DEF_AB = Object.keys(DAMAGE_ABILITIES).filter((k) => DAMAGE_ABILITIES[k] !== 'attacker' && gen.abilities.get(S.toID(k)))
const ATK_IT = ['life-orb', 'expert-belt', 'muscle-band', 'wise-glasses', 'normal-gem', 'metronome', 'light-ball',
  ...TYPE_BOOST_ITEMS.map((i) => i.id), 'other-item']
const DEF_IT = [...RESIST_BERRIES.map((b) => b.id), 'air-balloon', 'other-item']
const STATUS = { burn: 'brn', poison: 'psn', paralyze: 'par', sleep: 'slp', freeze: 'frz' }
const WEATHER = { sun: 'Sun', rain: 'Rain', sand: 'Sand', snow: 'Snow' }
const TERRAIN = { electric: 'Electric', grassy: 'Grassy', psychic: 'Psychic', misty: 'Misty' }
const SCREEN = { reflect: 'isReflect', lightScreen: 'isLightScreen', auroraVeil: 'isAuroraVeil' }
const itemName = (id) => (id === 'other-item' ? 'Leftovers' : nameOf(id))
const lower = (a) => a.map((t) => t.toLowerCase())
const statsOf = (p) => ({ hp: p.maxHP(), atk: p.rawStats.atk, def: p.rawStats.def, spa: p.rawStats.spa, spd: p.rawStats.spd, spe: p.rawStats.spe })

function writeGolden() {
  const g = S.Generations.get(0)
  const P = (n, o) => new S.Pokemon(g, n, { level: 50, ...o })
  const cases = [
    { name: '烈咬陸鯊 地震 → 熾焰咆哮虎（雙打全體技）', a: ['Garchomp', { evs: { atk: 32 } }], d: ['Incineroar', { evs: { hp: 32, def: 2 } }], m: 'Earthquake', f: { gameType: 'Doubles' }, x: { spread: true, doubleScreen: true } },
    { name: '仙子伊布 妖精皮膚巨聲 → 烈咬陸鯊', a: ['Sylveon', { ability: 'Pixilate', evs: { spa: 32 } }], d: ['Garchomp', {}], m: 'Hyper Voice', x: { atkAbility: 'pixilate' } },
    { name: 'Mega 大力鱷 Dragonize 泰山壓頂 → 烈咬陸鯊', a: ['Feraligatr-Mega', { ability: 'Dragonize', evs: { atk: 32 } }], d: ['Garchomp', { evs: { hp: 32 } }], m: 'Body Slam', x: { atkAbility: 'dragonize', abilityConditionMet: true } },
    { name: '晴天 生命寶珠 熱風 擊中要害 → 堅硬岩石班基拉斯', a: ['Charizard', { item: 'Life Orb', evs: { spa: 32 } }], d: ['Tyranitar', { ability: 'Solid Rock' }], m: 'Heat Wave', crit: true, f: { weather: 'Sun' }, x: { atkItem: 'life-orb', defAbility: 'solid-rock', crit: true, weather: 'sun' } },
    { name: '沙暴下岩石特防 ×1.5 水炮 → 班基拉斯', a: ['Primarina', { evs: { spa: 32 } }], d: ['Tyranitar', { evs: { hp: 32, spd: 32 } }], m: 'Hydro Pump', f: { weather: 'Sand' }, x: { weather: 'sand' } },
    { name: '精神衝擊打物防，吃反射壁 → 烈咬陸鯊', a: ['Gengar', { evs: { spa: 32 } }], d: ['Garchomp', { evs: { def: 32 } }], m: 'Psyshock', f: { defenderSide: { isReflect: true } }, x: { screen: 'reflect' } },
    { name: '燒傷 + 攻擊 -1 + 雙打反射壁 鐵頭 → 鋼鎧鴉', a: ['Kingambit', { status: 'brn', boosts: { atk: -1 }, evs: { atk: 32 } }], d: ['Corviknight', {}], m: 'Iron Head', f: { gameType: 'Doubles', defenderSide: { isReflect: true } }, x: { burned: true, atkRank: -1, screen: 'reflect', doubleScreen: true } },
    { name: '技術高手 子彈拳 → 多重鱗片快龍', a: ['Scizor', { ability: 'Technician', evs: { atk: 32 } }], d: ['Dragonite', { ability: 'Multiscale' }], m: 'Bullet Punch', x: { atkAbility: 'technician', defAbility: 'multiscale' } },
    { name: '青草場地 地震威力減半 → 轟擂金剛猩', a: ['Garchomp', { evs: { atk: 32 } }], d: ['Rillaboom', { evs: { hp: 32 } }], m: 'Earthquake', f: { terrain: 'Grassy' }, x: { terrain: 'grassy' } },
    { name: '電氣場地 飄浮的攻擊方不加成 → 鋼鎧鴉', a: ['Rotom-Wash', { evs: { spa: 32 } }], d: ['Corviknight', {}], m: 'Thunderbolt', f: { terrain: 'Electric' }, x: { terrain: 'electric' } },
    { name: '特攻 +2 達人帶 冰凍光束 → 厚脂肪烈咬陸鯊（4 倍）', a: ['Primarina', { item: 'Expert Belt', boosts: { spa: 2 }, evs: { spa: 32 } }], d: ['Garchomp', { ability: 'Thick Fat', evs: { hp: 32, spd: 32 } }], m: 'Ice Beam', x: { atkItem: 'expert-belt', atkRank: 2, defAbility: 'thick-fat' } },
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

const N = Number(process.env.N || 20000)
// --write-scenarios：把一致的情境（每招最多 2 組）存成黃金測試，讓 vitest 不必安裝 Smogon 也能檢查招式規則
const WRITE_SCENARIOS = process.argv.includes('--write-scenarios')
const scenarioCases = []
const perMove = {}
let ok = 0, skipped = 0, koChecked = 0
const koBad = []
const bad = []
for (let i = 0; i < N; i++) {
  const sc = {
    atk: pick(SPECIES), def: pick(SPECIES), move: pick(MOVES),
    atkAbility: maybe(ATK_AB, 0.5), defAbility: maybe(DEF_AB, 0.5),
    atkItem: maybe(ATK_IT), defItem: maybe(DEF_IT),
    weather: maybe(Object.keys(WEATHER)), terrain: maybe(Object.keys(TERRAIN)), screen: maybe(Object.keys(SCREEN), 0.3),
    doubles: rnd() < 0.5, crit: rnd() < 0.15, atkStatus: maybe(Object.keys(STATUS), 0.2), defStatus: maybe(Object.keys(STATUS), 0.2),
    helpingHand: rnd() < 0.3, friendGuard: rnd() < 0.3, stealthRock: rnd() < 0.2,
    atkRank: rnd() < 0.3 ? Math.floor(rnd() * 13) - 6 : 0,
    defRank: rnd() < 0.3 ? Math.floor(rnd() * 13) - 6 : 0,
    atkHp: rnd() < 0.3 ? pick([10, 33, 34, 50, 75]) : 100, defHp: rnd() < 0.2 ? pick([20, 50, 90]) : 100,
    abilityOn: rnd() < 0.5, alliesFainted: rnd() < 0.3 ? Math.floor(rnd() * 4) : 0,
    metronome: Math.floor(rnd() * 6), hits: rnd() < 0.5 ? 2 + Math.floor(rnd() * 4) : 0,
    evA: pick([0, 2, 17, 32]), evD: pick([0, 5, 32]), evH: pick([0, 32]), evS: pick([0, 32]),
  }
  const mvData = gen.moves.get(S.toID(sc.move))
  // 三旋擊：Smogon 允許超過 3 次，遊戲最多 3 次
  if (sc.move === 'Triple Axel' && sc.hits > 3) sc.hits = 3
  const slug = slugOf(sc.move)
  // 親子愛＋半減果：Smogon 讓第二擊也吃半減果（遊戲中第一擊就吃掉了）
  if (sc.atkAbility === 'parental-bond' && RESIST_BERRIES.some((b) => b.id === sc.defItem)) sc.defItem = null
  // 親子愛＋流星光束／電光束：Smogon 讓第二擊再特攻 +1（重複計算蓄力）
  if (sc.atkAbility === 'parental-bond' && ['Meteor Beam', 'Electro Shot'].includes(sc.move)) sc.atkAbility = null
  const mkP = (name, side) => new S.Pokemon(gen, name, side === 'a' ? {
    level: 50, ability: sc.atkAbility ? nameOf(sc.atkAbility) : 'Pressure', item: sc.atkItem ? itemName(sc.atkItem) : undefined,
    evs: { atk: sc.evA, spa: sc.evA, def: sc.evA, spe: sc.evS }, boosts: { atk: sc.atkRank, spa: sc.atkRank, def: sc.atkRank },
    status: sc.atkStatus ? STATUS[sc.atkStatus] : '', abilityOn: sc.abilityOn, alliesFainted: sc.alliesFainted,
  } : {
    level: 50, ability: sc.defAbility ? nameOf(sc.defAbility) : 'Pressure', item: sc.defItem ? itemName(sc.defItem) : undefined,
    evs: { hp: sc.evH, def: sc.evD, spd: sc.evD, atk: sc.evD }, boosts: { def: sc.defRank, spd: sc.defRank },
    status: sc.defStatus ? STATUS[sc.defStatus] : '',
  })
  const A = mkP(sc.atk, 'a'), D = mkP(sc.def, 'd')
  const atkCur = sc.atkHp >= 100 ? A.maxHP() : Math.max(1, Math.floor(A.maxHP() * sc.atkHp / 100))
  const defCur = sc.defHp >= 100 ? D.maxHP() : Math.max(1, Math.floor(D.maxHP() * sc.defHp / 100))
  A.originalCurHP = atkCur; D.originalCurHP = defCur
  const mv = new S.Move(gen, sc.move, {
    isCrit: sc.crit, ability: A.ability, hits: sc.hits || undefined, timesUsedWithMetronome: sc.atkItem === 'metronome' && sc.metronome ? sc.metronome : undefined,
  })
  const field = new S.Field({
    gameType: sc.doubles ? 'Doubles' : 'Singles',
    weather: sc.weather ? WEATHER[sc.weather] : undefined,
    terrain: sc.terrain ? TERRAIN[sc.terrain] : undefined,
    attackerSide: { isHelpingHand: sc.doubles && sc.helpingHand },
    defenderSide: { ...(sc.screen ? { [SCREEN[sc.screen]]: true } : {}), isFriendGuard: sc.doubles && sc.friendGuard, isSR: sc.stealthRock },
  })
  let ref
  try { ref = S.calculate(gen, A, D, mv, field) } catch (e) { skipped++; if (process.env.DEBUG) console.log("ERR", sc.move, e.message); continue }
  // Smogon 的回傳：數字（固定傷害）、16 段陣列、或連續攻擊／親子愛的每次命中陣列
  let refHits = ref.damage
  if (typeof refHits === 'number') refHits = [Array(16).fill(refHits)]
  else if (typeof refHits[0] === 'number' && refHits.length !== 16) refHits = refHits.map((d) => Array(16).fill(d))
  else if (!Array.isArray(refHits[0])) refHits = [refHits]
  const refZero = refHits.every((h) => h.every((x) => !x))

  // 報仇：Smogon 依速度判斷先後；攻擊方速度較快才算先攻
  const aSpe = ref.attacker.stats.spe, dSpe = ref.defender.stats.spe
  const movesLast = !(aSpe > dSpe)
  // 逆襲：Smogon 只計算正的能力等級，所以永遠不會加倍
  const cond = slug === 'payback' ? movesLast : false
  const scInput = {
    level: 50, doubles: sc.doubles,
    attacker: {
      apiName: slugOf(sc.atk), types: lower(A.types), stats: statsOf(A), rank: sc.atkRank,
      ability: sc.atkAbility, item: sc.atkItem, status: sc.atkStatus, hpPct: sc.atkHp, isMega: false,
      crit: sc.crit,
      // 分析：Smogon 在攻擊方較慢時自動成立
      abilityOn: ABILITY_TOGGLES.includes(sc.atkAbility) && (sc.abilityOn || (sc.atkAbility === 'analytic' && movesLast)),
      alliesFainted: sc.alliesFainted, boostCount: Math.max(0, sc.atkRank) * 3, metronomeUses: sc.atkItem === 'metronome' ? sc.metronome : 0,
      weightKg: A.weightkg,
    },
    defender: {
      apiName: slugOf(sc.def), types: lower(D.types), stats: statsOf(D), rank: sc.defRank,
      ability: sc.defAbility, item: sc.defItem, status: sc.defStatus, hpPct: sc.defHp, isMega: false,
      weightKg: D.weightkg,
    },
    move: { slug, type: mvData.type.toLowerCase(), category: mvData.category.toLowerCase(), power: mvData.basePower },
    options: { hits: sc.hits || undefined, moveCondition: cond, atkSpeed: aSpe, defSpeed: dSpe },
    field: { weather: sc.weather, terrain: sc.terrain, helpingHand: sc.helpingHand, screen: sc.screen, friendGuard: sc.friendGuard, stealthRock: sc.stealthRock },
  }
  const mine = calcScenario(scInput)
  if (!mine) { skipped++; if (process.env.DEBUG) console.log("NULL", sc.move); continue }
  const myHits = mine.immune ? [Array(16).fill(0)] : mine.hitRolls
  let same = mine.immune ? refZero
    : myHits.length === refHits.length && myHits.every((h, k) => h.every((r, j) => r === refHits[k][j]))
  // 擊倒判定：排除 Smogon 會計入回合結束效果的情境（沙暴傷害、青草場地回復、異常狀態傷害、吃剩的東西）
  const endOfTurn = sc.weather === 'sand' || sc.weather === 'snow' || sc.terrain === 'grassy' ||
    ['burn', 'poison'].includes(sc.defStatus) || sc.defItem === 'other-item' || D.hasAbility('Dry Skin')
  if (same && !mine.immune && !endOfTurn && mine.ko && refHits.length === 1 && mine.ko.hits <= 4) {
    const rk = ref.kochance(false)
    // 節拍器：Smogon 的 kochance 在設定連續使用次數時會失效；束縛類招式會加上回合結束的束縛傷害
    if (sc.atkItem === 'metronome' || /trapping|Salt Cure/.test(rk.text)) { if (same) ok++; continue }
    const refBeyond = !rk.n || rk.n > 4
    const k = mine.ko
    const good = k.beyond ? refBeyond : (k.hits === rk.n && Math.abs(k.chance - rk.chance) < 1e-9)
    // 半減果、多重鱗片：Smogon 第二擊之後仍套用，我們視為已吃掉／已失效
    if (!mine.laterChanges) {
      koChecked++
      if (!good) { same = false; koBad.push({ sc, mine: k, ref: { n: rk.n, chance: rk.chance, text: rk.text } }) }
    }
  }
  if (same && WRITE_SCENARIOS && (perMove[slug] = (perMove[slug] || 0) + 1) <= 2) {
    scenarioCases.push({ name: `${sc.atk} ${sc.move} → ${sc.def}`, input: scInput, hits: refHits })
  }
  if (same) ok++
  else bad.push({ sc, mine: mine.immune ? 'immune:' + mine.immuneReason : myHits.map((h) => h.join(',')).join(' | '), ref: refHits.map((h) => h.join(',')).join(' | '), A: mine.A, D: mine.D, bp: mine.power, desc: (() => { try { return ref.desc() } catch { return "" } })() })
}
console.log(`match ${ok}/${ok + bad.length}（略過 ${skipped} 組；擊倒判定比對 ${koChecked} 組，不一致 ${koBad.length} 組）`)
for (const b of koBad.slice(0, 3)) console.log('KO', JSON.stringify(b))
const tag = (b) => Object.entries(b.sc).filter(([k, v]) => v && !['atk', 'def', 'evA', 'evD', 'evH', 'evS', 'metronome', 'hits', 'atkHp', 'defHp', 'abilityOn', 'alliesFainted'].includes(k)).map(([k, v]) => `${k}=${v}`).join(' ')
const counts = {}
for (const b of bad) for (const t of tag(b).split(' ')) counts[t] = (counts[t] || 0) + 1
console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30))
for (const b of bad.slice(0, Number(process.env.SHOW || 6))) console.log(JSON.stringify(b))
if (WRITE_SCENARIOS) {
  const file = fileURLToPath(new URL('../src/utils/__tests__/fixtures/damageScenario.golden.json', import.meta.url))
  const body = { _comment: '由 @smogon/calc 的冠軍賽規則產生的每次命中 16 段亂數，用來比對 calcScenario。重新產生：node scripts/compare-damage-calc.mjs --write-scenarios', cases: scenarioCases }
  writeFileSync(file, JSON.stringify(body) + '\n')
  console.log(`已寫入 ${scenarioCases.length} 組到 ${file}`)
}
