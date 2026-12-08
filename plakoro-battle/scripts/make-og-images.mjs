// 產生分享預覽圖 public/og/<語言>.jpg（1200×630）。不在建置流程裡，改圖時手動執行一次：
//   node scripts/make-og-images.mjs
// 需要本機有 Playwright（npx playwright 可用的 Chromium）。
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const pub = fileURLToPath(new URL('../public/', import.meta.url))
const TEXT = {
  'zh-TW': { title: 'PLAKORO 資料與對戰', sub: '招式圖鑑・骰子圖鑑・規則 Q&A・線上對戰', tag: '非官方玩家自製' },
  en: { title: 'PLAKORO Database & Battles', sub: 'Move dex · Dice dex · Rules Q&A · Online battles', tag: 'Unofficial fan site' },
  ja: { title: 'プラコロ データ＆対戦', sub: 'ワザ図鑑・キャラコロ図鑑・ルールQ&A・オンライン対戦', tag: '非公式ファンサイト' },
}
const DICE = ['st02-01.webp', 'st04-01.webp', 'st01-01.webp']
const img = async (f) => `data:image/webp;base64,${(await readFile(`${pub}images/dice/${f}`)).toString('base64')}`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await mkdir(`${pub}og`, { recursive: true })
const dice = await Promise.all(DICE.map(img))
for (const [locale, t] of Object.entries(TEXT)) {
  await page.setContent(`<!doctype html><html lang="${locale}"><body style="margin:0">
  <div style="width:1200px;height:630px;box-sizing:border-box;padding:72px;background:linear-gradient(135deg,#14161f,#232838 60%,#4a56d6);color:#f1f3f9;font-family:'Noto Sans CJK TC','Noto Sans CJK JP','Noto Sans',system-ui,sans-serif;display:flex;flex-direction:column;justify-content:space-between">
    <div style="font-size:30px;color:#aab4ff;font-weight:700">Poké PLAKORO Dex</div>
    <div>
      <div style="font-size:72px;font-weight:800;line-height:1.15">${t.title}</div>
      <div style="font-size:32px;color:#b7bdcd;margin-top:20px">${t.sub}</div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:flex-end">
      <div style="font-size:24px;color:#8e96aa;white-space:nowrap">${t.tag}</div>
      <div style="display:flex;gap:12px">${dice.map((src) => `<img src="${src}" style="width:150px;height:150px;border-radius:24px;background:#fff;object-fit:contain">`).join('')}</div>
    </div>
  </div></body></html>`)
  await page.screenshot({ path: `${pub}og/${locale}.jpg`, type: "jpeg", quality: 85 })
}
await browser.close()
