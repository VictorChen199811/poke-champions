#!/usr/bin/env node
// 每日同步：重跑所有官方資料的匯入腳本，和目前版本比對，列出有哪些變動。
// 用法：npm run sync            （在本機跑，結果印在終端機）
// 排程由 .github/workflows/plakoro-data-sync.yml 執行，有變動時會開 PR。
//
// 這支腳本只負責「抓資料 + 說明差異」；要不要採用由人決定（審 PR）。

import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const IMPORTS = [
  { script: 'import-official.mjs', file: 'src/data/cards.json', label: '招式卡與角色卡' },
  { script: 'import-products.mjs', file: 'src/data/products.json', label: '商品' },
  { script: 'import-dice.mjs', file: 'src/data/dice.json', label: '角色骰' },
  { script: 'import-faq.mjs', file: 'src/data/faq.json', label: '規則 Q&A' },
]

const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' })
const readJson = (file) => JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'))
// 比對的基準版本，預設是目前的 HEAD；指定較舊的版本可以檢視「從那時到現在官方改了什麼」
const BASELINE = process.env.SYNC_BASELINE_REF || 'HEAD'
/** 基準版本裡的內容；那個版本還沒有這個檔案時回傳 null */
function committedJson(file) {
  const r = git('show', `${BASELINE}:./${file}`)
  return r.status === 0 ? JSON.parse(r.stdout) : null
}
// 抓取日期每天都會變，不算資料變動
const withoutDate = (data) => ({ ...data, fetchedAt: undefined })
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** 兩個清單依 id 比對：新增、移除、內容有變的項目 */
function diffById(before, after, describe) {
  const prev = new Map(before.map((x) => [x.id, x]))
  const next = new Map(after.map((x) => [x.id, x]))
  return {
    added: after.filter((x) => !prev.has(x.id)).map(describe),
    removed: before.filter((x) => !next.has(x.id)).map(describe),
    changed: after.filter((x) => prev.has(x.id) && !same(prev.get(x.id), x)).map((x) => `${describe(x)}：${changedFields(prev.get(x.id), x).join('、')}`),
  }
}
const changedFields = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]))

const DESCRIBE = {
  'src/data/products.json': (d) => ({ list: d.products, name: (p) => `${p.id} ${p.nameJa.replace(/\s+/g, ' ')}` }),
  'src/data/dice.json': (d) => ({ list: d.dice, name: (x) => `${x.id} ${x.captionJa}` }),
  'src/data/faq.json': (d) => ({ list: d.items, name: (x) => `${x.id} ${x.question.split('\n')[0].slice(0, 40)}` }),
}

function section(label, parts) {
  const lines = []
  for (const [title, items] of parts) {
    if (!items.length) continue
    lines.push(`**${title}（${items.length}）**`)
    // 清單太長時只列前 30 筆，完整內容看檔案差異
    lines.push(...items.slice(0, 30).map((s) => `- ${s}`))
    if (items.length > 30) lines.push(`- …另有 ${items.length - 30} 筆`)
  }
  return lines.length ? [`### ${label}`, ...lines, ''] : []
}

const report = []
const failures = []
let changed = false

for (const { script, file, label } of IMPORTS) {
  const before = committedJson(file)
  const run = spawnSync(process.execPath, [resolve(ROOT, 'scripts', script)], { cwd: ROOT, encoding: 'utf8' })
  if (run.status !== 0) {
    // 匯入失敗多半是官方頁面改版；保留舊資料，讓排程以失敗結束，才會有人收到通知
    failures.push(`${label}：${(run.stderr || run.stdout).trim().split('\n').slice(-3).join(' / ')}`)
    git('checkout', '--', file)
    continue
  }
  const after = readJson(file)
  if (before && same(withoutDate(before), withoutDate(after))) {
    // 只有抓取日期不同：還原，避免每天產生沒有意義的變動
    writeFileSync(resolve(ROOT, file), JSON.stringify(before, null, 1) + '\n')
    continue
  }
  changed = true
  if (!before) {
    report.push(`### ${label}`, '- 第一次匯入', '')
  } else if (file === 'src/data/cards.json') {
    const moves = diffById(before.moves, after.moves, (m) => `${m.id} ${m.nameJa}（${m.pokemon}）`)
    const pokemon = diffById(before.pokemon, after.pokemon, (p) => `${p.id} ${p.nameJa}`)
    report.push(...section(label, [
      ['新增寶可夢', pokemon.added], ['移除寶可夢', pokemon.removed], ['寶可夢資料變動', pokemon.changed],
      ['新增招式卡', moves.added], ['移除招式卡', moves.removed], ['招式卡內容變動', moves.changed],
    ]))
  } else {
    const { list: a, name } = DESCRIBE[file](before)
    const { list: b } = DESCRIBE[file](after)
    const d = diffById(a, b, name)
    report.push(...section(label, [['新增', d.added], ['移除', d.removed], ['內容變動', d.changed]]))
  }
}

// 匯入時下載的圖片也算變動
const images = git('status', '--porcelain', '--', 'public/images').stdout.trim().split('\n').filter(Boolean)
if (images.length) {
  changed = true
  report.push('### 圖片', `- 新增或更新 ${images.length} 個檔案`, '')
}

const body = [
  '## PLAKORO 官方資料同步',
  '',
  failures.length ? ['### ⚠️ 匯入失敗', ...failures.map((f) => `- ${f}`), ''].join('\n') : null,
  changed ? report.join('\n') : failures.length ? null : '沒有變動。',
  changed
    ? [
        '### 合併前要檢查',
        '- 新的寶可夢或招式：`src/game/names.js` 要補中文與英文名稱，否則畫面會顯示日文原名。',
        '- 新的商品種類或內容物：`src/i18n/terms/products.*.json` 要補用詞（測試會擋下沒有對應用詞的項目）。',
        '- 新的套組：晶片構成要另外從照片建檔（`src/data/chips.json`），並在本機的確認頁核對。',
      ].join('\n')
    : null,
].filter((x) => x !== null).join('\n')

console.log(body)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body + '\n')
if (process.env.SYNC_REPORT_FILE) writeFileSync(process.env.SYNC_REPORT_FILE, body + '\n')
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\nfailed=${failures.length > 0}\n`)
// 有任何一項匯入失敗就以失敗結束；有變動的部分仍然會被保留下來
process.exit(failures.length ? 1 : 0)
