// 天梯的段位與分數規則（不碰畫面與網路，方便測試）。設計見 PLAN.md 的 Rank。
//
// 段位：精靈球級、超級球級、高級球級、大師球級，每級 Ⅲ→Ⅱ→Ⅰ 三個小段，最上面是冠軍級（用積分）。
// 每個小段 0～100 分，滿 100 分升一個小段（多出來的分數帶過去）。
// 排位一場是三戰兩勝，分數以整場的勝負計算。
import { seededRng } from '../simulate.js'

export const TIER_ORDER = ['poke', 'great', 'ultra', 'master', 'champion']
/** 一個小段的滿分 */
export const POINTS_PER_SUB = 100
/** 贏一場的基本分、連勝每場多加的分數、單場最多 */
export const WIN_POINTS = 20
export const STREAK_BONUS = 5
export const WIN_MAX = 35
/** 輸一場扣的分數（級越高扣越多） */
export const LOSS_POINTS = { poke: 10, great: 15, ultra: 15, master: 20 }
/** Ⅰ 在 0 分時再輸，掉回 Ⅱ 的這個分數 */
export const DROP_TO_POINTS = 50
/** 冠軍級：起始積分與 Elo 的 K 值 */
export const CHAMPION_START = 1500
export const ELO_K = 32
/** 換季時往下掉幾個小段 */
export const SEASON_DROP = 3

/** 升段的順序：精靈球 Ⅲ、Ⅱ、Ⅰ、超級球 Ⅲ…大師球 Ⅰ（共 12 段），之後是冠軍級 */
export const STEPS = TIER_ORDER.slice(0, -1).flatMap((tier) => [3, 2, 1].map((sub) => ({ tier, sub })))
const CHAMPION_STEP = STEPS.length

export const stepOf = (p) => (p.tier === 'champion' ? CHAMPION_STEP : STEPS.findIndex((s) => s.tier === p.tier && s.sub === p.sub))
const fromStep = (i) => (i >= CHAMPION_STEP ? { tier: 'champion', sub: null } : STEPS[i])

/** 賽季：每個月一季，用 YYYY-MM 表示（台灣時間） */
export function seasonOf(date = new Date()) {
  const d = new Date(date.getTime() + 8 * 3600 * 1000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function newProgress(season = seasonOf()) {
  return { season, tier: 'poke', sub: 3, points: 0, rating: null, streak: 0, wins: 0, losses: 0, best: 0 }
}

/** 冠軍級打一場後的新積分 */
export function eloAfter(rating, foeRating, won) {
  const expected = 1 / (1 + 10 ** ((foeRating - rating) / 400))
  return Math.round(rating + ELO_K * ((won ? 1 : 0) - expected))
}

/**
 * 打完一場（三戰兩勝）之後的進度。
 * @param {object} p 目前的進度
 * @param {boolean} won
 * @param {{ foeRating?: number }} [opts] 冠軍級時對手的積分
 * @returns {{ progress: object, delta: number, change: 'up' | 'down' | 'champion' | null }}
 *   delta：這場的分數變化（冠軍級是積分變化）；change：有沒有升段、掉段、進冠軍級
 */
export function applyResult(p, won, { foeRating = CHAMPION_START } = {}) {
  const next = { ...p, wins: p.wins + (won ? 1 : 0), losses: p.losses + (won ? 0 : 1), streak: won ? p.streak + 1 : 0 }
  if (p.tier === 'champion') {
    next.rating = eloAfter(p.rating ?? CHAMPION_START, foeRating, won)
    return { progress: next, delta: next.rating - (p.rating ?? CHAMPION_START), change: null }
  }
  let change = null
  let delta
  if (won) {
    delta = Math.min(WIN_POINTS + STREAK_BONUS * p.streak, WIN_MAX)
    next.points = p.points + delta
    if (next.points >= POINTS_PER_SUB) {
      const step = stepOf(p) + 1
      Object.assign(next, fromStep(step))
      if (next.tier === 'champion') {
        next.points = 0
        next.rating = CHAMPION_START
        change = 'champion'
      } else {
        next.points -= POINTS_PER_SUB
        change = 'up'
      }
    }
  } else {
    delta = -LOSS_POINTS[p.tier]
    next.points = p.points + delta
    if (next.points < 0) {
      // Ⅰ 在 0 分再輸掉回 Ⅱ；Ⅱ 是保段點、Ⅲ 是這一級最低段，都不會掉
      if (p.sub === 1 && p.points === 0) {
        next.sub = 2
        next.points = DROP_TO_POINTS
        change = 'down'
      } else {
        next.points = 0
        delta = -p.points
      }
    }
  }
  next.best = Math.max(p.best ?? 0, stepOf(next))
  return { progress: next, delta, change }
}

/** 換季：往下掉 SEASON_DROP 個小段（冠軍級掉回大師球級），分數、連勝、勝敗歸零，保留最高段位 */
export function startSeason(p, season) {
  const step = Math.max(0, Math.min(stepOf(p), CHAMPION_STEP) - SEASON_DROP)
  return { ...newProgress(season), ...fromStep(step), best: step }
}

/** 讀出存起來的進度；格式不對就從頭開始，季別不同就換季 */
export function loadProgress(raw, season = seasonOf()) {
  let p = null
  try {
    p = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    p = null
  }
  if (!isValid(p)) return newProgress(season)
  return p.season === season ? p : startSeason(p, season)
}

function isValid(p) {
  if (!p || typeof p !== 'object' || typeof p.season !== 'string') return false
  if (!TIER_ORDER.includes(p.tier)) return false
  if (p.tier === 'champion') { if (!Number.isFinite(p.rating)) return false } else if (![1, 2, 3].includes(p.sub)) return false
  if (p.pending != null && typeof p.pending !== 'string') return false
  return [p.points, p.streak, p.wins, p.losses].every((n) => Number.isInteger(n) && n >= 0) && p.points < POINTS_PER_SUB
}

/**
 * 打到一半離開（重新整理、關掉分頁）：開打前會記下 pending（對手 id），
 * 下次讀到還沒結束的場次就算輸，避免輸了就重新整理。
 */
export function settlePending(p, foeRating = CHAMPION_START) {
  if (!p.pending) return p
  const { progress } = applyResult({ ...p, pending: null }, false, { foeRating })
  return progress
}

/** 排名用的分數：段位越高、分數越多越前面；冠軍級依積分 */
export const standingScore = (p) => (p.tier === 'champion' ? 100000 + (p.rating ?? CHAMPION_START) : stepOf(p) * POINTS_PER_SUB + p.points)

/** 兩份進度取比較好的那份（登入時把這台裝置的進度和帳號裡的合併） */
export function betterProgress(a, b) {
  if (!a) return b
  if (!b) return a
  if (a.season !== b.season) return a.season > b.season ? a : b
  return standingScore(a) >= standingScore(b) ? a : b
}

// ── 對手與排行榜 ──

/** 從玩家目前所在級的訓練家裡抽一位對手（冠軍級挑積分最接近的幾位），盡量不要連續遇到同一位 */
export function pickOpponent(p, standings, rng = Math.random, lastId = null) {
  let pool = standings.filter((s) => s.trainer.tier === p.tier)
  if (p.tier === 'champion') {
    const me = p.rating ?? CHAMPION_START
    pool = [...pool].sort((a, b) => Math.abs(a.rating - me) - Math.abs(b.rating - me)).slice(0, 4)
  }
  const fresh = pool.filter((s) => s.trainer.id !== lastId)
  const list = fresh.length ? fresh : pool
  return list[Math.floor(rng() * list.length)]
}

/** 訓練家每天互相打幾場（排行榜每天變動） */
export const NPC_MATCHES_PER_DAY = 3
const DAY = 24 * 3600 * 1000

/** 季初（台灣時間每月 1 日 0 點）的時間 */
export function seasonStart(season) {
  const [y, m] = season.split('-').map(Number)
  return Date.UTC(y, m - 1, 1) - 8 * 3600 * 1000
}

/**
 * 某一天電腦訓練家的段位：每一季從名單上的初始段位開始，每天各打幾場（勝率一半），
 * 只在自己的級裡升降。用季別與日期當種子，大家看到的排行榜都一樣。
 * @param {object[]} trainers src/data/trainers.json
 * @returns {{ trainer: object, tier: string, sub: number | null, points: number, rating: number | null }[]}
 */
export function npcStandings(trainers, now = Date.now()) {
  const season = seasonOf(new Date(now))
  const days = Math.max(0, Math.floor((now - seasonStart(season)) / DAY))
  return trainers.map((trainer) => {
    let p = {
      ...newProgress(season),
      tier: trainer.tier,
      sub: trainer.tier === 'champion' ? null : trainer.subRank,
      points: trainer.tier === 'champion' ? 0 : trainer.points,
      rating: trainer.tier === 'champion' ? trainer.rating : null,
    }
    const rng = seededRng(hash(`${season}:${trainer.id}`))
    for (let d = 0; d < days; d++) {
      for (let k = 0; k < NPC_MATCHES_PER_DAY; k++) {
        const won = rng() < 0.5
        const { progress } = applyResult(p, won, { foeRating: CHAMPION_START })
        // 訓練家的強度固定在自己的級：升出去或掉下來都不算，停在原地
        p = progress.tier === trainer.tier ? progress : { ...p, streak: 0 }
      }
    }
    return { trainer, tier: p.tier, sub: p.sub, points: p.points, rating: p.rating }
  })
}

function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/**
 * 排行榜：電腦訓練家與自己，依段位與分數排序。
 * @returns {{ rank: number, me: boolean, trainer?: object, tier: string, sub: number | null, points: number, rating: number | null }[]}
 */
export function leaderboard(standings, mine = null) {
  const rows = standings.map((s) => ({ ...s, me: false }))
  if (mine) rows.push({ me: true, tier: mine.tier, sub: mine.sub, points: mine.points, rating: mine.rating })
  rows.sort((a, b) => standingScore(b) - standingScore(a) || (a.me ? -1 : b.me ? 1 : 0))
  return rows.map((r, i) => ({ ...r, rank: i + 1 }))
}
