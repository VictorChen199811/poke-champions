// 勝率頁用的整理：讀 scripts/simulate-matchups.mjs 產生的 matchups.json，
// 算出每隻寶可夢的平均勝率、強度分級、對各對手的勝率與各招式的勝率。
import data from '../data/matchups.json'

/** 強度分級的門檻（平均勝率） */
export const TIERS = [
  { id: 'S', min: 0.58 },
  { id: 'A', min: 0.53 },
  { id: 'B', min: 0.47 },
  { id: 'C', min: 0.42 },
  { id: 'D', min: 0 },
]
export const tierOf = (rate) => TIERS.find((t) => rate >= t.min).id

/** 招式至少要出現在這麼多場才列出勝率，太少的不準 */
export const MOVE_MIN_GAMES = 100

export function summarize(d = data) {
  const ids = d.pokemon
  const rows = ids.map((id, i) => {
    let wins = 0
    let games = 0
    const matchups = []
    ids.forEach((foe, j) => {
      if (i === j || !d.played[i][j]) return
      wins += d.wins[i][j]
      games += d.played[i][j]
      matchups.push({ id: foe, rate: d.wins[i][j] / d.played[i][j], games: d.played[i][j] })
    })
    const rate = games ? wins / games : 0
    const moves = Object.entries(d.moves[id] ?? {})
      .filter(([, [g]]) => g >= MOVE_MIN_GAMES)
      .map(([moveId, [g, w]]) => ({ id: moveId, rate: w / g, games: g }))
      .sort((a, b) => b.rate - a.rate)
    return { id, rate, games, tier: tierOf(rate), matchups: matchups.sort((a, b) => b.rate - a.rate), moves }
  })
  const ranking = [...rows].sort((a, b) => b.rate - a.rate)
  ranking.forEach((r, i) => { r.rank = i + 1 })
  return {
    ranking,
    byId: new Map(rows.map((r) => [r.id, r])),
    /** 相剋表：matrix[i][j] 是 ids[i] 對 ids[j] 的勝率，順序和強度排行相同 */
    order: ranking.map((r) => r.id),
    rateOf: (a, b) => {
      const i = ids.indexOf(a)
      const j = ids.indexOf(b)
      return i === j || !d.played[i]?.[j] ? null : d.wins[i][j] / d.played[i][j]
    },
    totalGames: d.totalGames,
    gamesPerPair: d.gamesPerPair,
    firstRate: d.first.games ? d.first.wins / d.first.games : 0,
    avgTurns: d.avgTurns,
    generatedAt: d.generatedAt,
  }
}

export const WIN_RATES = summarize()
