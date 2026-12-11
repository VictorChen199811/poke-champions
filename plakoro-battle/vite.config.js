import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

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
  plugins: [vue(), sitemapPlugin()],
  server: { port: 5180, strictPort: true },
  build: {
    // 直接輸出到主站建置結果裡的子資料夾，一起部署到同一個 Hosting
    outDir: '../poke-champions-frontend/dist/plakoro',
    emptyOutDir: true,
  },
})
