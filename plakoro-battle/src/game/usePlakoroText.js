// 把資料與引擎事件轉成目前語言的文字。效果說明由結構化的效果產生，不直接顯示卡面原文。
import { useI18n } from 'vue-i18n'
import { db } from '../engine/index.js'
import { pokemonName, moveName, PRODUCTS } from './names.js'
import { pokemonDiceImage } from './dice.js'

// 能量圖示上的短標：中文與日文用單字，英文用兩個字母（Fire 與 Fighting 首字母相同）
const SHORT_EN = {
  grass: 'Gr', fire: 'Fi', water: 'Wa', electric: 'Li', psychic: 'Ps', fighting: 'Fg',
  dark: 'Dk', steel: 'Me', flying: 'Sk', dragon: 'Dr', normal: 'Co',
}

export function usePlakoroText() {
  const { t, locale } = useI18n()

  const typeLabel = (type) => t(`plakoro.types.${type}`)
  const typeShort = (type) => (locale.value === 'en' ? SHORT_EN[type] : typeLabel(type))
  const faceLabel = (face) => t(`plakoro.faces.${face}`)
  const facesLabel = (faces) => faces.map(faceLabel).join(t('plakoro.listSep'))
  const energiesLabel = (energies) =>
    energies.length ? energies.map(typeLabel).join(locale.value === 'en' ? ' ' : '') : t('plakoro.log.noEnergy')

  const pokemonLabel = (id) => pokemonName(id, db.pokemon.get(id)?.nameJa ?? id, locale.value)
  const moveLabel = (moveOrId) => {
    const move = typeof moveOrId === 'string' ? db.moves.get(moveOrId) : moveOrId
    return move ? moveName(move.nameJa, locale.value) : ''
  }
  // 寶可夢一律用牠的角色骰照片來表示（這個站談的是骰子，不是寶可夢本身）
  const pokemonImage = pokemonDiceImage

  const productLabel = (id) => {
    const p = PRODUCTS[id]
    if (!p) return id
    return t(`product.${p.category}`, { no: p.no, name: p.pokemon ? pokemonLabel(p.pokemon) : '' })
  }

  function conditionText(c) {
    switch (c.kind) {
      case 'selfHpAtMost': return t('plakoro.cond.selfHpAtMost', { n: c.hp })
      case 'opponentType': return t('plakoro.cond.opponentType', { type: typeLabel(c.type) })
      case 'opponentDice': return t('plakoro.cond.opponentDice', { faces: facesLabel(c.faces) })
      case 'prevOwnMoveEnergySucceeded':
        return t('plakoro.cond.prevOwnMoveEnergySucceeded', { move: moveName(c.moveNameJa, locale.value) })
      default: return t(`plakoro.cond.${c.kind}`)
    }
  }

  function effectBody(e) {
    const fx = (key, params) => t(`plakoro.fx.${key}`, params)
    switch (e.kind) {
      case 'damage':
      case 'damageFixed':
      case 'damagePerSuccess':
      case 'selfDamage':
      case 'damageReduction':
        return fx(e.kind, { n: e.amount })
      case 'damagePerEnergy':
      case 'healPerEnergy':
      case 'damageReductionPerEnergy':
        return fx(e.kind, { n: e.amount, type: typeLabel(e.energy) })
      case 'damageMultiplier': return fx('damageMultiplier', { n: e.factor })
      case 'damagePerOpponentDice': return fx(e.kind, { rolls: e.rolls, faces: facesLabel(e.faces), n: e.amount })
      case 'damageByOpponentEnergy': return fx(e.kind, { dice: e.dice, n: e.amount })
      case 'heal': return e.amount === 'full' ? fx('healFull') : fx('heal', { n: e.amount })
      case 'immunity':
        if (e.whenOpponentDice) return fx('immunityFaces', { faces: facesLabel(e.whenOpponentDice) })
        if (e.threshold != null) return fx('immunityThreshold', { n: e.threshold })
        return fx('immunity')
      case 'energyDice': {
        const key = `energy${e.target === 'self' ? 'Self' : 'Opp'}${e.delta > 0 ? 'Up' : 'Down'}`
        return fx(key, { n: Math.abs(e.delta) })
      }
      case 'diceRolls': return fx('diceRolls', { n: e.count })
      // 卡面上「擲出進化圖案」是用圖示表示的，這裡放一個標記，由 RichText 換成官方圖示
      case 'evolve': return fx('evolve', { n: e.hpBonus, icon: '{{icon:evolution}}' })
      case 'rerollDice': return fx(e.replacesBase ? 'rerollDiceReplace' : 'rerollDice', { n: e.count })
      case 'rerollOpponentEnergy':
      case 'swapChips':
        return fx(e.kind, { n: e.count })
      case 'forceOpponentDiceFace': return fx(e.kind, { faces: faceLabel(e.face) })
      case 'opponentMoveFailsOnDice': return fx(e.kind, { faces: facesLabel(e.faces) })
      case 'copyOpponentLastMoveDamage':
      case 'cancelSelfDamage':
      case 'noWeakness':
      case 'rerollDiceUntilFail':
      case 'lockMove':
      case 'blockOpponentDice':
      case 'fail':
      case 'repeatMove':
      case 'lockOwnDiceFace':
      case 'extraTurn':
      case 'chooseOpponentMove':
        return fx(e.kind)
      default: return fx('unsupported')
    }
  }

  const effectText = (e) => (e.condition ? conditionText(e.condition) : '') + effectBody(e)
  /** 一組效果（同一段卡面文字）合成一句 */
  const effectsText = (effects) => effects.map(effectText).join(locale.value === 'en' ? '; ' : '；')

  return {
    typeLabel, typeShort, faceLabel, facesLabel, energiesLabel,
    pokemonLabel, moveLabel, pokemonImage, productLabel, effectText, effectsText,
  }
}
