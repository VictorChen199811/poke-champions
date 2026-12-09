// 產生 src/data/trainers.json：天梯的電腦訓練家名單（段位、職業、名字、三隻的隊伍）。
// 用法：npm run trainers            產生名單
//       npm run trainers -- --check [場數] [--tier 段位] 另外實測各段位的強度（訓練家對隨機三隻隊伍的三戰兩勝勝率），不寫檔
// 依 src/data/matchups.json 的勝率挑寶可夢與招式；名單是固定的種子，重跑結果相同。
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const { module: rank } = await runnerImport(here('../src/game/rank/trainers.js'))
const { module: wr } = await runnerImport(here('../src/game/winRates.js'))
const names = JSON.parse(readFileSync(here('../src/data/trainer-names.json'), 'utf8'))
const trainers = rank.buildTrainers(wr.WIN_RATES, { names })

if (process.argv.includes('--check')) {
  const { module: sim } = await runnerImport(here('../src/game/simulate.js'))
  const { module: ai } = await runnerImport(here('../src/game/ai.js'))
  const games = Number(process.argv[process.argv.indexOf('--check') + 1]) || 150
  const rng = sim.seededRng(7)
  console.log(`各段位訓練家 vs 隨機三隻隊伍（普通難度電腦），三戰兩勝，每段 ${games} 場：`)
  const only = process.argv.includes('--tier') ? process.argv[process.argv.indexOf('--tier') + 1] : null
  for (const tier of rank.RANK_TIERS.filter((x) => !only || x.id === only)) {
    const list = trainers.filter((t) => t.tier === tier.id)
    let wins = 0
    let played = 0
    for (let i = 0; i < games; i++) {
      const t = list[i % list.length]
      const foeTeam = []
      while (foeTeam.length < rank.TEAM_SIZE) {
        const s = ai.randomSetup(rng)
        if (!foeTeam.some((x) => x.pokemonId === s.pokemonId)) foeTeam.push(s)
      }
      const winner = rank.simulateMatch(t, foeTeam, wr.WIN_RATES, sim.simulateGame, 'normal', rng)
      if (winner === null) continue
      played++
      if (winner === 0) wins++
    }
    console.log(`  ${tier.id.padEnd(8)} ${((wins / played) * 100).toFixed(1)}%（${played} 場，電腦難度 ${tier.level}）`)
  }
} else {
  writeFileSync(here('../src/data/trainers.json'), JSON.stringify(trainers, null, 1) + '\n')
  console.log(`完成：${trainers.length} 位訓練家`)
}
