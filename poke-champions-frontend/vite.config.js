import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { collectIconNames, iconFontUrl } from './scripts/materialIcons.mjs'

const SITE = 'https://victorpoke-champions.com'
const LOCALES = ['zh-TW', 'en', 'ja']

/**
 * 建置時把每隻寶可夢的詳情頁（/:locale/pokemon/:apiName）補進 dist/sitemap.xml。
 * 固定頁面仍寫在 public/sitemap.xml；寶可夢名單從後端名冊 API 取得，名冊更新後重新部署就會跟上。
 * 取不到名單（例如本機沒設 VITE_API_BASE_URL、後端暫時連不上）時只印警告，保留固定頁面的 sitemap，不讓建置失敗。
 */
function pokemonSitemapPlugin(env) {
  let outDir = 'dist'
  return {
    name: 'pokemon-sitemap',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      const apiRoot = (env.VITE_API_BASE_URL || '').replace(/\/$/, '')
      if (!apiRoot) {
        console.warn('[pokemon-sitemap] 沒有 VITE_API_BASE_URL，sitemap 不加入寶可夢詳情頁')
        return
      }
      let names
      try {
        const res = await fetch(`${apiRoot}/api/roster/pokemon`, {
          headers: env.VITE_API_KEY ? { 'X-Api-Key': env.VITE_API_KEY } : {},
          signal: AbortSignal.timeout(30000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const list = await res.json()
        names = [...new Set(list.map((p) => String(p?.apiName || '').trim()).filter(Boolean))]
      } catch (err) {
        console.warn(`[pokemon-sitemap] 取不到寶可夢名單（${err.message}），sitemap 不加入寶可夢詳情頁`)
        return
      }
      if (names.length === 0) {
        console.warn('[pokemon-sitemap] 寶可夢名單是空的，sitemap 不加入寶可夢詳情頁')
        return
      }

      const url = (locale, name) => `${SITE}/${locale}/pokemon/${encodeURIComponent(name)}`
      const entries = names.flatMap((name) => LOCALES.map((locale) => [
        '  <url>',
        `    <loc>${url(locale, name)}</loc>`,
        ...LOCALES.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${url(l, name)}"/>`),
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${url('en', name)}"/>`,
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.6</priority>',
        '  </url>',
      ].join('\n')))

      const file = resolve(outDir, 'sitemap.xml')
      const xml = await readFile(file, 'utf8')
      const block = `\n  <!-- 寶可夢詳情頁（建置時由名冊 API 產生） -->\n${entries.join('\n')}\n\n</urlset>`
      await writeFile(file, xml.replace(/\s*<\/urlset>\s*$/, block) + '\n')
      console.log(`[pokemon-sitemap] 加入 ${names.length} 隻寶可夢 × ${LOCALES.length} 種語言`)
    },
  }
}

/**
 * 圖示字型只下載網站用到的圖示（見 scripts/materialIcons.mjs）。
 * index.html 的 %MATERIAL_ICONS_URL% 在建置／開發時換成帶 icon_names 的網址。
 */
function materialIconsPlugin() {
  return {
    name: 'material-icons-subset',
    transformIndexHtml(html) {
      const url = iconFontUrl(collectIconNames([resolve('src')]))
      return html.replace('%MATERIAL_ICONS_URL%', url.replace(/&/g, '&amp;'))
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [vue(), materialIconsPlugin(), pokemonSitemapPlugin(env)],
    test: {
      setupFiles: ['./src/test/setup.js'],
    },
    server: {
      // 後台的 PLAKORO 資料頁會讀隔壁專案的 plakoro-battle/src/data（和寶可夢名稱表）
      fs: { allow: ['.', '../plakoro-battle/src/data', '../plakoro-battle/src/game/names.js'] },
      proxy: {
        // PLAKORO 對戰站是另一個專案（plakoro-battle，port 5180）；開發時轉送過去，和正式環境一樣在同一個網域下切換
        '/plakoro': {
          target: 'http://localhost:5180',
          ws: true,
        },
        '/api': {
          target: 'http://localhost:8080',
          changeOrigin: true,
        },
      },
    },
  }
})
