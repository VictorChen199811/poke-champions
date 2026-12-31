import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { collectIconNames, iconFontUrl } from './scripts/materialIcons.mjs'
import { seoBuildPlugin } from './scripts/seoBuild.mjs'
import { appManifestPlugin } from './scripts/appManifest.mjs'
import { offlinePlugin } from './scripts/offlineBuild.mjs'
import { dataVersion } from './scripts/typeData.mjs'

/**
 * 圖示字型只下載網站用到的圖示（見 scripts/materialIcons.mjs）。
 * index.html 的 %MATERIAL_ICONS_URL% 在建置／開發時換成帶 icon_names 的網址。
 */
function materialIconsPlugin() {
  return {
    name: 'material-icons-subset',
    transformIndexHtml(html) {
      const url = iconFontUrl(collectIconNames([resolve('src')]))
      return html.replaceAll('%MATERIAL_ICONS_URL%', url.replace(/&/g, '&amp;'))
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    // seoBuildPlugin：建置後預渲染固定頁面的 HTML 並產生 sitemap.xml（見 scripts/seoBuild.mjs）
    plugins: [vue(), materialIconsPlugin(), appManifestPlugin(), offlinePlugin(env), seoBuildPlugin(env)],
    define: { __TYPE_DATA_VERSION__: JSON.stringify(dataVersion) },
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
