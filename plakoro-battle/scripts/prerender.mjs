// vite build 之後執行：為每個語言的每個公開頁面產生一份靜態 HTML（標題、說明、canonical、
// 分享預覽、結構化資料與內容摘要），讓搜尋引擎與社群分享不用執行 JavaScript 也讀得到。
// 頁面內容在 src/seo/pages.js；透過 Vite 載入，才能沿用 import.meta.glob 等寫法。
import { createServer } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const outDir = join(root, '../poke-champions-frontend/dist/plakoro')

const vite = await createServer({ root, configFile: false, base: '/plakoro/', logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' })
try {
  const { LOCALES, seoPages, pageFile } = await vite.ssrLoadModule('/src/seo/pages.js')
  const { renderPage } = await vite.ssrLoadModule('/src/seo/render.js')
  const template = await readFile(join(outDir, 'index.html'), 'utf8')
  let count = 0
  for (const locale of LOCALES) {
    for (const page of seoPages(locale)) {
      const file = join(outDir, pageFile(locale, page.path))
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, renderPage(template, locale, page))
      count++
    }
  }
  console.log(`prerender: ${count} 頁`)
} finally {
  await vite.close()
}
