import { calcStat, getAttackEffectiveness } from '../composables/useTeamStore'
import { isStatusLikeMove } from './damageCalc'
import { isKnownStatusMove, abilityDefenseModifier } from './battleRules'

const EMPTY_POINTS = {
  hp: 0,
  attack: 0,
  defense: 0,
  specialAttack: 0,
  specialDefense: 0,
  speed: 0,
}

function normalizeType(value) {
  if (!value) return ''
  return String(value?.type || value?.name || value).toLowerCase()
}

export function resolveTypes(payload) {
  const arr = Array.isArray(payload?.typesInfo)
    ? payload.typesInfo
    : Array.isArray(payload?.types)
      ? payload.types
      : Array.isArray(payload)
        ? payload
        : []
  return arr.map(normalizeType).filter(Boolean)
}

function moveType(move) {
  return normalizeType(move?.type)
}

function moveName(move) {
  return String(move?.name || move?.moveName || move?.displayName || '').trim()
}

function moveRate(move) {
  return Number(move?.presenceRate ?? move?.rate ?? 0) || 0
}

function multiplierVsTypes(attackType, defenderTypes) {
  if (!attackType || !defenderTypes?.length) return 1
  return defenderTypes.reduce((acc, defType) => acc * getAttackEffectiveness(attackType, defType), 1)
}

function scoreAttackMultiplier(mult) {
  if (mult >= 4) return 4
  if (mult >= 2) return 2
  if (mult > 1) return 1
  if (mult === 1) return 0.4
  if (mult === 0) return -2.5
  return -1
}

function scoreDefenseMultiplier(mult) {
  if (mult >= 4) return -5
  if (mult >= 2) return -3
  if (mult > 1) return -1
  if (mult === 1) return -0.25
  if (mult === 0) return 2.5
  return 1
}

function bestMoveIntoTarget(moves, targetTypes) {
  let best = { move: null, type: '', multiplier: 1, score: 0 }
  for (const move of moves || []) {
    if (!move || isStatusLikeMove(move)) continue
    const type = moveType(move)
    if (!type) continue
    const multiplier = multiplierVsTypes(type, targetTypes)
    const score = scoreAttackMultiplier(multiplier)
    if (score > best.score || (score === best.score && multiplier > best.multiplier)) {
      best = { move, type, multiplier, score }
    }
  }
  return best
}

function threatMovePool(opponent) {
  // 變化招（隱形岩、戲法空間…）不會造成屬性傷害，不能當成攻擊威脅
  const moves = Array.isArray(opponent?.moves)
    ? opponent.moves.filter((m) => !!moveType(m) && !isKnownStatusMove(m)).slice(0, 4)
    : []
  if (moves.length) return { source: 'meta', moves }
  const types = resolveTypes(opponent)
  return {
    source: 'typeFallback',
    moves: types.map((type) => ({ name: type, moveName: type, type, _typeFallback: true })),
  }
}

function opponentThreatIntoMember(opponent, memberTypes, memberAbility = null) {
  const pool = threatMovePool(opponent)
  const abilityMod = abilityDefenseModifier(memberAbility)
  let worst = { move: null, type: '', multiplier: 1, score: 0, source: pool.source }
  for (const move of pool.moves) {
    const type = moveType(move)
    const multiplier = multiplierVsTypes(type, memberTypes) * (abilityMod?.[type] ?? 1)
    const score = scoreDefenseMultiplier(multiplier) * (moveRate(move) > 0 ? Math.max(0.35, moveRate(move)) : 1)
    if (score < worst.score || (score === worst.score && multiplier > worst.multiplier)) {
      worst = { move, type, multiplier, score, source: pool.source }
    }
  }
  return worst
}

function memberSpeed(member) {
  return calcStat(member?.pokemon, 'speed', member?.statPoints || EMPTY_POINTS, member?.nature || 'serious')
}

function opponentSpeed(opponent) {
  return calcStat(opponent?.pokemon, 'speed', EMPTY_POINTS, 'serious')
}

function scoreMember(member, opponents) {
  const memberTypes = resolveTypes(member)
  const speed = memberSpeed(member)
  const perOpponent = []
  let attackScore = 0
  let defenseScore = 0
  let speedScore = 0
  let coverageCount = 0
  let riskCount = 0

  for (const opponent of opponents) {
    if (!opponent?.pokemon) continue
    const targetTypes = resolveTypes(opponent)
    const bestHit = bestMoveIntoTarget(member.moves, targetTypes)
    const threat = opponentThreatIntoMember(opponent, memberTypes, member.ability)
    const oppSpeed = opponentSpeed(opponent)
    const speedDelta = speed - oppSpeed
    const speedPart = speedDelta >= 15 ? 0.8 : speedDelta > 0 ? 0.45 : speedDelta <= -15 ? -0.8 : -0.25

    attackScore += bestHit.score
    defenseScore += threat.score
    speedScore += speedPart
    if (bestHit.multiplier >= 2) coverageCount += 1
    if (threat.multiplier >= 2) riskCount += 1

    perOpponent.push({
      opponent,
      bestHit,
      threat,
      speedDelta,
      score: bestHit.score + threat.score + speedPart,
    })
  }

  const total = attackScore + defenseScore + speedScore + coverageCount * 0.4 - riskCount * 0.55
  return {
    member,
    total,
    attackScore,
    defenseScore,
    speedScore,
    coverageCount,
    riskCount,
    perOpponent,
  }
}

function combinations(items, size) {
  const result = []
  function walk(start, combo) {
    if (combo.length === size) {
      result.push(combo)
      return
    }
    for (let i = start; i <= items.length - (size - combo.length); i += 1) {
      walk(i + 1, [...combo, items[i]])
    }
  }
  walk(0, [])
  return result
}

function isMegaMember(member) {
  const pokemon = member?.pokemon
  return Boolean(pokemon?.isMega || pokemon?.mega)
}

function megaCount(combo) {
  return combo.reduce((count, row) => count + (isMegaMember(row.member) ? 1 : 0), 0)
}

function combinationScore(combo, opponents) {
  let score = combo.reduce((sum, row) => sum + row.total, 0)
  for (const opponent of opponents) {
    const targetTypes = resolveTypes(opponent)
    const best = combo.reduce((max, row) => {
      const hit = bestMoveIntoTarget(row.member.moves, targetTypes)
      return Math.max(max, hit.multiplier)
    }, 0)
    if (best >= 4) score += 2
    else if (best >= 2) score += 1.2
    else if (best <= 0.5) score -= 0.8
  }

  const sharedRisks = new Map()
  combo.forEach((row) => {
    row.perOpponent.forEach((entry) => {
      if (entry.threat.multiplier < 2) return
      const key = entry.threat.type || entry.opponent?.pokemon?.apiName || ''
      if (!key) return
      sharedRisks.set(key, (sharedRisks.get(key) || 0) + 1)
    })
  })
  for (const count of sharedRisks.values()) {
    if (count > 1) score -= (count - 1) * 0.8
  }
  return score
}

function buildReasons(row) {
  const reasons = []
  if (row.coverageCount >= 3) reasons.push({ key: 'coverage', value: row.coverageCount })
  if (row.riskCount <= 1) reasons.push({ key: 'safe', value: row.riskCount })
  if (row.speedScore > 1) reasons.push({ key: 'speed' })
  if (row.riskCount >= 3) reasons.push({ key: 'risky', value: row.riskCount })
  if (!reasons.length) reasons.push({ key: 'balanced' })
  return reasons
}

function bestLeads(recommendations, leadCount) {
  if (leadCount === 1) {
    return recommendations.slice().sort((a, b) => b.total - a.total).slice(0, 1)
  }
  return combinations(recommendations, 2)
    .map((combo) => {
      const sharedRiskTypes = new Set()
      let overlapPenalty = 0
      combo.forEach((row) => {
        row.perOpponent.forEach((entry) => {
          if (entry.threat.multiplier >= 2) {
            const key = entry.threat.type || ''
            if (sharedRiskTypes.has(key)) overlapPenalty += 1
            else sharedRiskTypes.add(key)
          }
        })
      })
      return { combo, score: combo[0].total + combo[1].total - overlapPenalty }
    })
    .sort((a, b) => b.score - a.score)[0]?.combo || recommendations.slice(0, 2)
}

export function recommendBattlePicks({ format = 'singles', myTeam = [], opponentTeam = [] }) {
  const pickCount = format === 'doubles' ? 4 : 3
  const leadCount = format === 'doubles' ? 2 : 1
  const members = (myTeam || []).filter((m) => !!m?.pokemon)
  const opponents = (opponentTeam || []).filter((m) => !!m?.pokemon)

  if (members.length < pickCount || !opponents.length) {
    return {
      ready: false,
      pickCount,
      leadCount,
      recommendations: [],
      leads: [],
      bench: [],
      opponentSources: [],
    }
  }

  const scored = members.map((member, idx) => ({ ...scoreMember(member, opponents), index: idx }))
  const legalCombos = combinations(scored, Math.min(pickCount, scored.length))
    .filter((combo) => megaCount(combo) <= 1)
  const comboPool = legalCombos.length ? legalCombos : combinations(scored.filter((row) => !isMegaMember(row.member)), Math.min(pickCount, scored.filter((row) => !isMegaMember(row.member)).length))
  const bestCombo = comboPool
    .map((combo) => ({ combo, score: combinationScore(combo, opponents) }))
    .sort((a, b) => b.score - a.score)[0]

  const recommendations = (bestCombo?.combo || scored.slice().sort((a, b) => b.total - a.total).filter((row, idx, arr) => !isMegaMember(row.member) || arr.slice(0, idx).every((prev) => !isMegaMember(prev.member))).slice(0, pickCount))
    .map((row) => ({ ...row, reasons: buildReasons(row) }))
    .sort((a, b) => b.total - a.total)
  const recommendationIndexes = new Set(recommendations.map((row) => row.index))
  const bench = scored
    .filter((row) => !recommendationIndexes.has(row.index))
    .map((row) => ({ ...row, reasons: buildReasons(row) }))
    .sort((a, b) => b.total - a.total)
  const leads = bestLeads(recommendations, leadCount)

  const opponentSources = opponents.map((opponent) => {
    const pool = threatMovePool(opponent)
    return {
      opponent,
      source: pool.source,
      moves: pool.moves,
    }
  })

  return {
    ready: true,
    pickCount,
    leadCount,
    score: bestCombo?.score || 0,
    recommendations,
    leads,
    bench,
    opponentSources,
  }
}
