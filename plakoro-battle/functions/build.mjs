// 把 Cloud Functions 的程式打包成一個檔案（lib/index.js）。
// 規則引擎、卡片資料、房間邏輯都放在分站的 src/ 與 server/，和網頁共用同一份；
// 部署時只會上傳 functions/ 這個資料夾，所以要先把它們打包進來。
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))

await build({
  entryPoints: [here('./src/index.js')],
  outfile: here('./lib/index.js'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  // Firebase 的套件由 functions/node_modules 提供，不打包
  external: ['firebase-admin', 'firebase-admin/*', 'firebase-functions', 'firebase-functions/*'],
  logLevel: 'info',
})
