// 圖示字型（Material Symbols Rounded）只下載網站用到的圖示，檔案從幾 MB 降到幾 KB。
// 建置與開發時由 vite.config.js 的 materialIconsPlugin 呼叫：掃描 src 裡所有引號字串與
// 標籤文字，凡是剛好等於某個圖示名稱的（例如 'expand_more'、>home<）都收進清單。
// 多收一些一般英文字（像 "search"）沒關係，只是字型大一點點；所以寫死在程式裡的圖示名稱
// 不需要手動登記。只有圖示名稱來自後端或外部資料時，才要加到 EXTRA_ICONS。
// 圖示名稱表來源：google/material-design-icons variablefont/MaterialSymbolsRounded[...].codepoints
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 不在原始碼裡、由資料決定的圖示名稱寫在這裡 */
export const EXTRA_ICONS = []

const NAMES_FILE = fileURLToPath(new URL('./material-symbols-names.txt', import.meta.url))
const SCAN_EXT = new Set(['.vue', '.js', '.ts', '.json', '.html'])
const TOKEN = /['"`>]([a-z0-9][a-z0-9_]*)['"`<]/g

let allNames
export function allIconNames() {
  allNames ??= new Set(readFileSync(NAMES_FILE, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean))
  return allNames
}

/** 從一段原始碼找出可能是圖示名稱的字 */
export function iconNamesInSource(source, names = allIconNames()) {
  const found = new Set()
  for (const m of source.matchAll(TOKEN)) if (names.has(m[1])) found.add(m[1])
  return found
}

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name === 'locales') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (SCAN_EXT.has(extname(name))) out.push(p)
  }
  return out
}

/** 掃描整個目錄（含 index.html 所在的根目錄檔案由呼叫端另外傳入），回傳排好序的圖示名稱 */
export function collectIconNames(dirs, extraFiles = []) {
  const names = allIconNames()
  const found = new Set(EXTRA_ICONS)
  const files = [...dirs.flatMap((d) => walk(d, [])), ...extraFiles]
  for (const f of files) for (const n of iconNamesInSource(readFileSync(f, 'utf8'), names)) found.add(n)
  return [...found].sort()
}

/** Google Fonts 的 icon_names 需要依字母排序、逗號分隔 */
export function iconFontUrl(iconNames) {
  return 'https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,100..700,0..1,0'
    + `&icon_names=${iconNames.join(',')}&display=block`
}
