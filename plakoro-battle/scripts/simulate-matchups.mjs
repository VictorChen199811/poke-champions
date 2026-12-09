// 產生 src/data/matchups.json：每一對寶可夢由電腦（normal 難度）對打，統計勝率。
// 用法：npm run simulate -- [每組場數，預設 200]
// 每組約 200 場、全部約 250 組，4 核心大概十幾分鐘。卡片資料或 AI 改動後重跑一次。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
// 引擎直接 import JSON，交給 Vite 載入，和網頁用同一份程式
const load = async () => {
  const { module: sim } = await runnerImport(here('../src/game/simulate.js'))
  const { module: eng } = await runnerImport(here('../src/engine/index.js'))
  return { ...sim, playablePokemon: eng.playablePokemon }
}

if (!isMainThread) {
  const { simulatePair, playablePokemon } = await load()
  const byId = new Map(playablePokemon().map((p) => [p.id, p]))
  parentPort.on('message', (job) => {
    if (!job) return process.exit(0)
    const result = simulatePair(byId.get(job.a), byId.get(job.b), { games: workerData.games, level: workerData.level, seed: job.seed })
    parentPort.postMessage({ ...job, result })
  })
  parentPort.postMessage(null)
} else {
  const games = Number(process.argv[2]) || 200
  const level = 'normal'
  const { playablePokemon } = await load()
  const ids = playablePokemon().map((p) => p.id)
  const jobs = []
  ids.forEach((a, i) => ids.forEach((b, j) => { if (i < j) jobs.push({ a, b, i, j, seed: 1000 + jobs.length }) }))
  const n = ids.length
  const wins = ids.map(() => ids.map(() => null))
  const played = ids.map(() => ids.map(() => null))
  const first = { games: 0, wins: 0 }
  const moves = Object.fromEntries(ids.map((id) => [id, {}]))
  let turns = 0
  let total = 0
  let done = 0
  const started = Date.now()

  await new Promise((resolve, reject) => {
    let next = 0
    let alive = Math.min(availableParallelism(), jobs.length)
    for (let w = 0; w < alive; w++) {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { games, level } })
      worker.on('error', reject)
      worker.on('message', (msg) => {
        if (msg) {
          const { i, j, a, b, result: r } = msg
          wins[i][j] = r.aWins
          wins[j][i] = r.games - r.aWins
          played[i][j] = played[j][i] = r.games
          first.games += r.firstGames
          first.wins += r.firstWins
          turns += r.turns
          total += r.games
          for (const id of [a, b]) {
            for (const [m, [g, w]] of Object.entries(r.moves[id])) {
              const row = (moves[id][m] ??= [0, 0])
              row[0] += g
              row[1] += w
            }
          }
          done++
          const sec = Math.round((Date.now() - started) / 1000)
          if (process.stdout.isTTY) process.stdout.write(`\r${done}/${jobs.length} 組（${sec} 秒）`)
          else if (done % 25 === 0) console.log(`${done}/${jobs.length} 組（${sec} 秒）`)
        }
        if (next < jobs.length) worker.postMessage(jobs[next++])
        else {
          worker.postMessage(null)
          if (--alive === 0) resolve()
        }
      })
    }
  })

  const data = {
    version: 1,
    generatedAt: new Date().toISOString().slice(0, 10),
    level,
    gamesPerPair: games,
    totalGames: total,
    avgTurns: Math.round((turns / total) * 10) / 10,
    first,
    pokemon: ids,
    // wins[i][j]：ids[i] 對 ids[j] 贏的場數；played[i][j]：實際分出勝負的場數（同一隻對自己為 null）
    wins,
    played,
    // moves[寶可夢][招式] = [帶這招的場數, 其中贏的場數]
    moves,
  }
  writeFileSync(here('../src/data/matchups.json'), JSON.stringify(data) + '\n')
  console.log(`\n完成：${n} 隻、${jobs.length} 組、${total} 場`)
}
