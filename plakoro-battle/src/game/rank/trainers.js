// 天梯的電腦訓練家（NPC）：依勝率模擬（matchups.json）替各段位挑寶可夢與招式。
// 由 scripts/make-trainers.mjs 產生固定的名單存到 src/data/trainers.json；
// 訓練家是長期存在的角色，隊伍不會因為每次重跑勝率模擬就跟著改變。
import { playablePokemon } from '../../engine/index.js'
import { autoDice } from '../ai.js'
import { seededRng } from '../simulate.js'

/** 每隊幾隻（和三戰兩勝的隊伍數相同） */
export const TEAM_SIZE = 3

/**
 * 段位（級）。pool 是從強度排行挑寶可夢的範圍（0 = 最強，1 = 最弱）；
 * moves：random 隨機 4 招、mixed 2 招最強＋2 招隨機、best 勝率最高的 4 招；
 * cover：組隊時挑互補的寶可夢（對每個對手至少有一隻打得過），否則隨機。
 * level 是電腦的難度（src/game/ai.js）。
 */
export const RANK_TIERS = [
  { id: 'poke', pool: [0.55, 1], moves: 'random', cover: false, level: 'easy', classes: ['youngster', 'lass', 'bugCatcher'] },
  { id: 'great', pool: [0.3, 0.85], moves: 'mixed', cover: false, level: 'normal', classes: ['hiker', 'fisherman', 'picnicker'] },
  { id: 'ultra', pool: [0.1, 0.7], moves: 'best', cover: false, level: 'hard', classes: ['blackBelt', 'psychic', 'beauty'] },
  { id: 'master', pool: [0, 0.45], moves: 'best', cover: true, level: 'hard', classes: ['gentleman', 'aceTrainer', 'veteran'] },
  { id: 'champion', pool: [0, 0.3], moves: 'best', cover: true, level: 'hard', classes: ['aceTrainer', 'veteran'] },
]

/** 訓練家職業的性別，用來挑名字（不分的兩邊都可以） */
export const CLASS_GENDER = {
  youngster: 'male', lass: 'female', bugCatcher: 'male', hiker: 'male', fisherman: 'male', picnicker: 'female',
  blackBelt: 'male', psychic: null, beauty: 'female', gentleman: 'male', aceTrainer: null, veteran: null,
}

/** 小段：每級 Ⅲ→Ⅰ（冠軍級沒有小段，用積分） */
export const SUB_RANKS = [3, 2, 1]

const shuffle = (list, rng) => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** 依段位規則挑 4 招。招式勝率來自 winRates.summarize() 的 moves（由高到低） */
export function pickMoves(pokemon, moveRates, style, rng) {
  const legal = pokemon.moves.map((m) => m.id)
  const ranked = moveRates.map((m) => m.id).filter((id) => legal.includes(id))
  // 沒有勝率資料的招式（樣本太少或新加入）排在最後
  const all = [...ranked, ...legal.filter((id) => !ranked.includes(id))].filter((id) => !pokemon.moves.find((m) => m.id === id).baseEffects.some((e) => e.kind === 'evolve'))
  if (style === 'best') return all.slice(0, 4)
  if (style === 'mixed') return [...all.slice(0, 2), ...shuffle(all.slice(2), rng).slice(0, 2)]
  return shuffle(all, rng).slice(0, 4)
}

/** 隊伍的涵蓋分數：每個對手，隊上最能打牠的那隻的勝率，平均起來 */
export function coverScore(team, rates) {
  const foes = rates.order
  return foes.reduce((sum, foe) => sum + Math.max(...team.map((id) => rates.rateOf(id, foe) ?? 0.5)), 0) / foes.length
}

/**
 * 挑 size 隻互補的寶可夢：第一隻隨機，之後每次從「加進來涵蓋分數最高」的前 top 名裡隨機挑一隻，
 * 讓各訓練家的隊伍不會都一樣。
 */
export function coverTeam(candidates, rates, size, rng, top = 3) {
  const team = [candidates[Math.floor(rng() * candidates.length)]]
  while (team.length < size) {
    const ranked = candidates
      .filter((id) => !team.includes(id))
      .map((id) => ({ id, s: coverScore([...team, id], rates) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, top)
    team.push(ranked[Math.floor(rng() * ranked.length)].id)
  }
  return team
}

/**
 * 排位採三戰兩勝：雙方各交三隻，開場公開彼此的三隻寶可夢（不公開招式與骰子），
 * 每局同時從還沒用過的隊伍裡選一隻。
 * 訓練家這一局派哪一隻：有 cover 的段位（大師球級以上）挑「對玩家還沒用過的寶可夢平均勝率最高」的一隻，其他隨機。
 * @param {object} trainer
 * @param {{ used?: number[], foeLeft?: string[] }} state used：訓練家用過的位置；foeLeft：玩家還沒用過的寶可夢
 * @returns {number} 隊伍中的位置
 */
export function pickMember(trainer, { used = [], foeLeft = [] } = {}, rates, rng = Math.random) {
  const tier = RANK_TIERS.find((t) => t.id === trainer.tier)
  const left = trainer.team.map((_, i) => i).filter((i) => !used.includes(i))
  if (!left.length) throw new Error('沒有可以派出的寶可夢')
  if (!tier?.cover || !foeLeft.length) return left[Math.floor(rng() * left.length)]
  const value = (i) => foeLeft.reduce((sum, foe) => sum + (rates.rateOf(trainer.team[i].pokemonId, foe) ?? 0.5), 0) / foeLeft.length
  return left.reduce((best, i) => (value(i) > value(best) ? i : best))
}

/**
 * 模擬一場三戰兩勝（勝率實測用）：玩家方每局從沒用過的隊伍隨機挑一隻。
 * @returns {0 | 1 | null} 贏的一方（0 = 訓練家）；有一局平手就回傳 null
 */
export function simulateMatch(trainer, foeTeam, rates, simulateGame, playerLevel, rng) {
  const used = [[], []]
  const wins = [0, 0]
  for (let game = 0; wins[0] < 2 && wins[1] < 2; game++) {
    const foeLeftIdx = foeTeam.map((_, i) => i).filter((i) => !used[1].includes(i))
    const mine = pickMember(trainer, { used: used[0], foeLeft: foeLeftIdx.map((i) => foeTeam[i].pokemonId) }, rates, rng)
    const theirs = foeLeftIdx[Math.floor(rng() * foeLeftIdx.length)]
    used[0].push(mine)
    used[1].push(theirs)
    const { winner } = simulateGame([trainer.team[mine], foeTeam[theirs]], game % 2, [trainer.level, playerLevel], rng)
    if (winner === null) return null
    wins[winner]++
  }
  return wins[0] === 2 ? 0 : 1
}

/** 段位的寶可夢池：強度排行中 pool 範圍內的寶可夢，至少 TEAM_SIZE 隻 */
export function tierPool(tier, rates) {
  const n = rates.order.length
  const from = Math.floor(tier.pool[0] * n)
  const to = Math.max(from + TEAM_SIZE, Math.ceil(tier.pool[1] * n))
  return rates.order.slice(from, to)
}

/**
 * 產生訓練家名單。
 * @param {ReturnType<import('../winRates.js').summarize>} rates
 * @param {{ perTier?: number, seed?: number, names?: { male: Record<string, string[]>, female: Record<string, string[]> } }} [opts]
 *   names：依性別、語言的名字清單（同一個位置是同一個人），名字不重複使用
 */
export function buildTrainers(rates, { perTier = 8, seed = 2026, names } = {}) {
  const rng = seededRng(seed)
  const byId = new Map(playablePokemon().map((p) => [p.id, p]))
  // 每個性別各自洗牌，依序發名字
  const queues = names ? Object.fromEntries(Object.entries(names).map(([g, byLoc]) => [g, shuffle([...Array(Math.min(...Object.values(byLoc).map((l) => l.length))).keys()], rng)])) : null
  const takeName = (trainerClass) => {
    if (!queues) return null
    const gender = CLASS_GENDER[trainerClass] ?? (queues.male.length >= queues.female.length ? 'male' : 'female')
    const i = queues[gender].shift()
    if (i === undefined) throw new Error(`名字不夠用（${gender}）`)
    return Object.fromEntries(Object.entries(names[gender]).map(([loc, list]) => [loc, list[i]]))
  }
  const trainers = []
  for (const tier of RANK_TIERS) {
    const pool = tierPool(tier, rates).filter((id) => byId.has(id))
    const used = new Set()
    for (let i = 0; i < perTier; i++) {
      // 同一級裡盡量不要出現三隻完全相同的隊伍
      let ids
      for (let tries = 0; tries < 30; tries++) {
        ids = tier.cover ? coverTeam(pool, rates, TEAM_SIZE, rng) : shuffle(pool, rng).slice(0, TEAM_SIZE)
        if (!used.has([...ids].sort().join())) break
      }
      used.add([...ids].sort().join())
      const team = ids.map((id) => {
        const moves = pickMoves(byId.get(id), rates.byId.get(id)?.moves ?? [], tier.moves, rng)
        return { pokemonId: id, moves, dice: autoDice(moves) }
      })
      const trainerClass = tier.classes[i % tier.classes.length]
      trainers.push({
        id: `${tier.id}-${String(i + 1).padStart(2, '0')}`,
        tier: tier.id,
        trainerClass,
        name: takeName(trainerClass),
        level: tier.level,
        // 初始段位：冠軍級用積分，其他級隨機分在 Ⅲ～Ⅰ、0～99 分，之後由每日模擬變動
        ...(tier.id === 'champion' ? { rating: 1500 + Math.round((rng() - 0.5) * 200) } : { subRank: SUB_RANKS[Math.floor(rng() * SUB_RANKS.length)], points: Math.floor(rng() * 100) }),
        team,
      })
    }
  }
  return trainers
}
