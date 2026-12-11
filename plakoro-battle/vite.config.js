import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const TYPES = ['grass', 'fire', 'water', 'electric', 'psychic', 'fighting', 'dark', 'steel', 'flying']
const isTypeList = (v) => Array.isArray(v) && v.every((t) => TYPES.includes(t))

/** 晶片資料長得對不對；不對就不寫檔，避免確認頁送來壞資料把檔案弄壞 */
function validChipData(data) {
  if (!data || typeof data.note !== 'string' || typeof data.products !== 'object') return false
  // 隨機盒（探險盒組）：每一隻寶可夢各自一筆，沒有固定面
  const packsOk = Object.values(data.randomPacks ?? {}).every((pack) =>
    pack && typeof pack.contents === 'object' && Object.values(pack.contents).every((c) =>
      typeof c.verified === 'boolean' && isTypeList(c.single) && Array.isArray(c.double) && c.double.every((x) => isTypeList(x) && x.length === 2)))
  if (!packsOk) return false
  return Object.values(data.products).every((p) => {
    if (typeof p.verified !== 'boolean') return false
    if (p.sameAs) return Array.isArray(p.sameAs) && p.sameAs.every((id) => id in data.products)
    return p.fixed && isTypeList(p.fixed.convex) && isTypeList(p.fixed.concave) && isTypeList(p.single)
      && Array.isArray(p.double) && p.double.every((c) => isTypeList(c) && c.length === 2)
  })
}

/**
 * 只在本機開發伺服器存在的端點：晶片確認頁按「寫回檔案」時，把確認後的資料存回 src/data/chips.json。
 * 正式建置不包含這個外掛（apply: 'serve'），線上沒有任何寫入的途徑。
 */
function chipReviewPlugin() {
  const target = fileURLToPath(new URL('./src/data/chips.json', import.meta.url))
  return {
    name: 'plakoro-chip-review',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/plakoro/__review/chips', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          return res.end('POST only')
        }
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', async () => {
          try {
            const data = JSON.parse(body)
            if (!validChipData(data)) throw new Error('資料格式不正確')
            await writeFile(target, JSON.stringify(data, null, 1) + '\n')
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ ok: true }))
          } catch (e) {
            res.statusCode = 400
            res.end(JSON.stringify({ ok: false, error: String(e.message || e) }))
          }
        })
      })
    },
  }
}

const SITE = 'https://victorpoke-champions.com'
const LOCALES = ['zh-TW', 'en', 'ja']

/**
 * 建置時產生 /plakoro/sitemap.xml：每個語言的每一頁各一筆，並互相標示其他語言的版本。
 * 寶可夢的招式頁從卡片資料列出來，官方出了新寶可夢、資料同步之後會自動多出來。
 * 不列入：好友對戰的房間網址（私人、會過期）與只帶查詢參數的網址。
 */
function sitemapPlugin() {
  return {
    name: 'plakoro-sitemap',
    apply: 'build',
    generateBundle() {
      const cards = JSON.parse(readFileSync(fileURLToPath(new URL('./src/data/cards.json', import.meta.url)), 'utf8'))
      const pages = [
        { path: '', priority: '0.8', changefreq: 'weekly' },
        ...['moves', 'rules', 'products', 'dice', 'chips', 'dice-stats', 'battle', 'pvp', 'rank', 'hp', 'builder'].map((path) => ({ path, priority: '0.7', changefreq: 'weekly' })),
        ...cards.pokemon.map((p) => ({ path: `moves/${p.id}`, priority: '0.5', changefreq: 'monthly' })),
      ]
      const url = (locale, path) => `${SITE}/plakoro/${locale}${path ? `/${path}` : ''}`
      const entries = pages.flatMap((page) => LOCALES.map((locale) => [
        '  <url>',
        `    <loc>${url(locale, page.path)}</loc>`,
        ...LOCALES.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${url(l, page.path)}"/>`),
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${url('en', page.path)}"/>`,
        `    <changefreq>${page.changefreq}</changefreq>`,
        `    <priority>${page.priority}</priority>`,
        '  </url>',
      ].join('\n')))
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
          ...entries,
          '</urlset>',
          '',
        ].join('\n'),
      })
    },
  }
}

export default defineConfig({
  // 與主站同一個網域，掛在 /plakoro/ 底下
  base: '/plakoro/',
  plugins: [vue(), chipReviewPlugin(), sitemapPlugin()],
  server: { port: 5180, strictPort: true },
  build: {
    // 直接輸出到主站建置結果裡的子資料夾，一起部署到同一個 Hosting
    outDir: '../poke-champions-frontend/dist/plakoro',
    emptyOutDir: true,
  },
})
