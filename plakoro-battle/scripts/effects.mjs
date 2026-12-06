// 把官方卡面的日文效果文字轉成結構化的「效果」物件，規則引擎只認這些物件，不解析文字。
//
// 效果一覽（kind）：
//   傷害類
//     damage              { amount, condition? }        追加傷害（加在招式傷害上）
//     damageFixed         { amount }                    招式本身無傷害，成功時直接造成 amount
//     damagePerSuccess    { amount }                    本招式角色骰每成功一次追加 amount
//     damagePerEnergy     { amount, energy }            依本次擲出的某類型能量數追加
//     damageMultiplier    { factor }                    本招式造成的傷害乘以 factor
//     damagePerOpponentDice { rolls, faces, amount }    對手擲角色骰 rolls 次，每出現 faces 追加 amount
//     damageByOpponentEnergy { dice, amount }           對手擲 dice 顆能量骰，最多的類型數量 × amount
//     copyOpponentLastMoveDamage {}                     造成對手上一個招式卡面寫的傷害
//     selfDamage          { amount }                    自己也受到傷害
//     cancelSelfDamage    {}                            取消本招式對自己的傷害
//     noWeakness          {}                            本招式不計算弱點
//   回復類
//     heal                { amount | 'full', condition? }
//     healPerEnergy       { amount, energy }
//   下一個對手回合的防禦
//     damageReduction     { amount, condition? }        受到的傷害 -amount（可疊加）
//     damageReductionPerEnergy { amount, energy }
//     immunity            { threshold?, whenOpponentDice? }  不受招式傷害（其他效果照常）
//   骰子數量與重擲
//     energyDice          { target: 'self'|'opponent', delta }   下一回合能量骰增減
//     diceRolls           { count }                     本招式角色骰共擲 count 次
//     rerollDice          { count }                     下一個自己回合可重擲角色骰 count 次
//     rerollDiceUntilFail {}                            再擲一次角色骰，直到失敗
//     rerollOpponentEnergy { count }                    對手下一招擲出的能量骰選 count 顆重擲
//   干擾對手
//     lockMove            {}                            選對手一個招式，下一回合不能用
//     chooseOpponentMove  {}                            對手下一回合的招式由自己選
//     blockOpponentDice   {}                            對手下一回合不能擲角色骰
//     forceOpponentDiceFace { face }                    對手下一回合角色骰固定為 face
//     opponentMoveFailsOnDice { faces }                 對手下一回合角色骰出現 faces 時招式失敗
//   流程類
//     fail                {}                            本招式失敗
//     repeatMove          {}                            再使用一次本招式，直到失敗
//     lockOwnDiceFace     {}                            下一個自己回合角色骰固定為這次的方向
//     extraTurn           {}                            再進行一次自己的回合
//     evolve              { hpBonus }                   進化骰成功時進化並 HP +hpBonus
//     swapChips           { count }                     選 count 顆能量骰更換晶片
//
// 條件（condition.kind）：
//     selfHpAtMost { hp }、opponentType { type }、opponentDice { faces }、
//     prevOwnMoveEnergySucceeded { moveNameJa }、prevOwnEnergyFailed {}、
//     prevOpponentEnergyFailed {}、tookNoDamageLastOpponentTurn {}

const FACE = {
  standing: 'stand', handstand: 'handstand', back: 'back', down: 'front',
  landscape01: 'left', landscape02: 'right',
}
const KANJI_TYPE = { 炎: 'fire', 草: 'grass', 水: 'water', 雷: 'electric' }

const faces = (s) => [...s.matchAll(/\[([a-z0-9]+)\]/g)].map((m) => {
  if (!FACE[m[1]]) throw new Error(`未知的方向圖示 ${m[1]}`)
  return FACE[m[1]]
})
const energy = (s) => (s.startsWith('[') ? s.slice(1, -1) : KANJI_TYPE[s])

const ICONS = '((?:\\[[a-z0-9]+\\])+)'
const TYPE = '(\\[[a-z]+\\]|炎|草|水|雷)'
const OPP_NEXT = '次の相手の番、'
const SELF_NEXT = '次の自分の番、'

// 每條規則：[句型, 產生效果的函式]。依序嘗試，從文字開頭一句一句消去。
const RULES = [
  // ── 帶條件的句型要排在一般句型之前 ──
  [`このポケモンの残りHPが(\\d+)以下なら、${OPP_NEXT}このポケモンが受けるダメージを-(\\d+)する。`,
    (hp, n) => ({ kind: 'damageReduction', amount: +n, condition: { kind: 'selfHpAtMost', hp: +hp } })],
  ['このポケモンの残りHPが(\\d+)以下なら、(\\d+)ダメージ追加。',
    (hp, n) => ({ kind: 'damage', amount: +n, condition: { kind: 'selfHpAtMost', hp: +hp } })],
  ['前の自分の番、「([^」]+)」のエネコロが成功していたなら、このポケモンのHPを(\\d+)回復する。',
    (name, n) => ({ kind: 'heal', amount: +n, condition: { kind: 'prevOwnMoveEnergySucceeded', moveNameJa: name } })],
  ['前の自分の番、「([^」]+)」のエネコロが成功していたなら、(\\d+)ダメージ追加。',
    (name, n) => ({ kind: 'damage', amount: +n, condition: { kind: 'prevOwnMoveEnergySucceeded', moveNameJa: name } })],
  ['前の自分の番、自分のワザのエネコロが失敗していたなら、(\\d+)ダメージ追加。',
    (n) => ({ kind: 'damage', amount: +n, condition: { kind: 'prevOwnEnergyFailed' } })],
  ['前の相手の番、相手のワザのエネコロが失敗していたなら、(\\d+)ダメージ追加。',
    (n) => ({ kind: 'damage', amount: +n, condition: { kind: 'prevOpponentEnergyFailed' } })],
  ['前の相手の番、このポケモンがワザのダメージを受けていないなら、(\\d+)ダメージ追加。',
    (n) => ({ kind: 'damage', amount: +n, condition: { kind: 'tookNoDamageLastOpponentTurn' } })],
  ['相手が(\\[[a-z]+\\])タイプなら、(\\d+)ダメージ追加。',
    (t, n) => ({ kind: 'damage', amount: +n, condition: { kind: 'opponentType', type: energy(t) } })],
  [`相手もキャラコロを振って、${ICONS}が出たなら、(\\d+)ダメージ追加。`,
    (f, n) => ({ kind: 'damage', amount: +n, condition: { kind: 'opponentDice', faces: faces(f) } })],

  // ── 傷害 ──
  ['(\\d+)ダメージ追加。', (n) => ({ kind: 'damage', amount: +n })],
  ['(\\d+)ダメージ与える。', (n) => ({ kind: 'damageFixed', amount: +n })],
  ['このワザでキャラコロが成功するたび、(\\d+)ダメージ追加。', (n) => ({ kind: 'damagePerSuccess', amount: +n })],
  [`エネコロで出た${TYPE}エネルギーの数×(\\d+)ダメージ追加。`,
    (t, n) => ({ kind: 'damagePerEnergy', amount: +n, energy: energy(t) })],
  ['このワザで与えるダメージは(\\d+)倍になる。', (n) => ({ kind: 'damageMultiplier', factor: +n })],
  [`相手はキャラコロを(\\d+)回振って、${ICONS}が出るたび(\\d+)ダメージ追加。`,
    (r, f, n) => ({ kind: 'damagePerOpponentDice', rolls: +r, faces: faces(f), amount: +n })],
  ['相手はエネコロを(\\d+)個振る。一番多く出たタイプのエネルギーの数×(\\d+)ダメージ追加。',
    (d, n) => ({ kind: 'damageByOpponentEnergy', dice: +d, amount: +n })],
  ['相手が最後に選んだワザに書かれているダメージを相手に与える。（選んだワザのキャラコロの効果は無視する。）',
    () => ({ kind: 'copyOpponentLastMoveDamage' })],
  ['このポケモンにも(\\d+)ダメージ。', (n) => ({ kind: 'selfDamage', amount: +n })],
  ['このワザの自分へのダメージをなくす。', () => ({ kind: 'cancelSelfDamage' })],
  ['このワザは弱点を計算しない。', () => ({ kind: 'noWeakness' })],

  // ── 回復 ──
  ['このポケモンのHPを(\\d+)回復する。', (n) => ({ kind: 'heal', amount: +n })],
  ['さらに(\\d+)回復する。', (n) => ({ kind: 'heal', amount: +n })],
  ['このポケモンのHPをすべて回復する。', () => ({ kind: 'heal', amount: 'full' })],
  [`エネコロで出た${TYPE}エネルギーの数1個につき、このポケモンのHPを(\\d+)回復する。`,
    (t, n) => ({ kind: 'healPerEnergy', amount: +n, energy: energy(t) })],

  // ── 下一個對手回合的防禦 ──
  [`${OPP_NEXT}このポケモンが受けるダメージを、このワザのエネコロで出た${TYPE}エネルギーの数1個につき、-(\\d+)する。`,
    (t, n) => ({ kind: 'damageReductionPerEnergy', amount: +n, energy: energy(t) })],
  [`${OPP_NEXT}このポケモンが受けるダメージを-(\\d+)する。`, (n) => ({ kind: 'damageReduction', amount: +n })],
  ['受けるダメージをさらに-(\\d+)する。', (n) => ({ kind: 'damageReduction', amount: +n })],
  [`${OPP_NEXT}このポケモンが受けるダメージが(\\d+)以下なら、そのダメージを受けない。`,
    (n) => ({ kind: 'immunity', threshold: +n })],
  [`${OPP_NEXT}相手が使うワザのキャラコロで${ICONS}が出たなら、そのワザのダメージを受けない。（ダメージ以外の効果は受ける。）`,
    (f) => ({ kind: 'immunity', whenOpponentDice: faces(f) })],
  [`${OPP_NEXT}このポケモンはワザのダメージを受けない。(?:（ダメージ以外の効果は受ける。）)?`,
    () => ({ kind: 'immunity' })],

  // ── 骰子數量與重擲 ──
  [`${OPP_NEXT}相手の(?:振る)?エネコロを(\\d+)個少なくする。`, (n) => ({ kind: 'energyDice', target: 'opponent', delta: -n })],
  [`${SELF_NEXT}自分の(?:振る)?エネコロを(\\d+)個少なくする。`, (n) => ({ kind: 'energyDice', target: 'self', delta: -n })],
  [`${SELF_NEXT}自分の(?:振る)?エネコロを(\\d+)個多くする。`, (n) => ({ kind: 'energyDice', target: 'self', delta: +n })],
  ['このワザはキャラコロを合計(\\d+)回振る。', (n) => ({ kind: 'diceRolls', count: +n })],
  [`${SELF_NEXT}キャラコロを(\\d+)回振りなおせる。`, (n) => ({ kind: 'rerollDice', count: +n })],
  ['\\d+回ではなく(\\d+)回振りなおせる。', (n) => ({ kind: 'rerollDice', count: +n, replacesBase: true })],
  ['もう1回キャラコロを振る\\)?。（失敗するまで繰り返せる。）', () => ({ kind: 'rerollDiceUntilFail' })],
  ['次の相手のワザで振ったエネコロを(\\d+)個選び、振りなおさせる。（振りなおすエネコロは自分が選ぶ。）',
    (n) => ({ kind: 'rerollOpponentEnergy', count: +n })],

  // ── 干擾對手 ──
  [`相手のワザを1つ選ぶ。${OPP_NEXT}そのワザは使えない。`, () => ({ kind: 'lockMove' })],
  [`${OPP_NEXT}相手が使うワザは自分が選ぶ。`, () => ({ kind: 'chooseOpponentMove' })],
  [`${OPP_NEXT}相手はキャラコロを振れない。`, () => ({ kind: 'blockOpponentDice' })],
  ['さらにキャラコロを振れない。', () => ({ kind: 'blockOpponentDice' })],
  [`${OPP_NEXT}相手のキャラコロの向きを(\\[[a-z0-9]+\\])にする。`, (f) => ({ kind: 'forceOpponentDiceFace', face: faces(f)[0] })],
  [`${OPP_NEXT}相手が使うワザのキャラコロで${ICONS}が出たなら、そのワザは失敗する。`,
    (f) => ({ kind: 'opponentMoveFailsOnDice', faces: faces(f) })],

  // ── 流程 ──
  ['このワザは失敗する。', () => ({ kind: 'fail' })],
  ['もう1回「[^」]+」を使う\\)?。（失敗するまでくり返せる。）', () => ({ kind: 'repeatMove' })],
  [`${SELF_NEXT}自分が振るキャラコロの向きを、このワザで出たキャラコロの向きにする。`, () => ({ kind: 'lockOwnDiceFace' })],
  ['もう1回自分の番を行う。（進化サイコロが失敗でも行う。）', () => ({ kind: 'extraTurn', evenIfEvolutionFails: true })],
  ['このワザは進化サイコロとキャラコロを同時に振り、\\[evolution\\]が出たら進化！さらにHPを＋(\\d+)！',
    (n) => ({ kind: 'evolve', hpBonus: +n })],
  ['自分のエネコロを(\\d+)個選び、カスタムチップを好きなだけつけ替える。（自分の持っているカスタムチップを使う。）',
    (n) => ({ kind: 'swapChips', count: +n })],
].map(([pattern, build]) => [new RegExp('^' + pattern), build])

/**
 * @param {string} text 官方效果文字（圖示已換成 [檔名]）
 * @returns {{ ok: boolean, effects: object[], rest: string }} ok=false 表示有句子無法辨識
 */
export function parseEffectText(text) {
  const effects = []
  let rest = text.trim()
  outer: while (rest) {
    for (const [re, build] of RULES) {
      const m = rest.match(re)
      if (m) {
        effects.push(build(...m.slice(1)))
        rest = rest.slice(m[0].length).trim()
        continue outer
      }
    }
    return { ok: false, effects, rest }
  }
  return { ok: true, effects, rest: '' }
}
