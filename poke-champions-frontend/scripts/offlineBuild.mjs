import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dataVersion, messages } from './typeData.mjs'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const digest = (content, encoding = 'hex') => createHash('sha256').update(content).digest(encoding)

// Compile only the shared calculator and its UI. No router, account, API or SPA entry.
export async function buildOfflinePage(damage = false) {
  const { build } = await import('vite')
  const { default: vue } = await import('@vitejs/plugin-vue')
  const entry = damage ? '../src/offline/damage/main.js' : '../src/offline/types.js'
  const labels = structuredClone(messages)
  let version = ''
  if (damage) {
    const sample = JSON.parse(read('../src/offline/damage/sample.json'))
    version = digest(JSON.stringify(sample)).slice(0, 8)
    for (const [locale, pack] of Object.entries(labels)) {
      pack.offlineDamage = JSON.parse(read(`../src/i18n/locales/${locale}.json`)).offlineDamage
    }
  }
  const result = await build({
    configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    plugins: [vue()],
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
      __TYPE_DATA_VERSION__: JSON.stringify(dataVersion),
      __DAMAGE_VERSION__: JSON.stringify(version),
    },
    build: {
      write: false,
      lib: { entry: fileURLToPath(new URL(entry, import.meta.url)), formats: ['iife'], name: 'OfflineTypes' },
    },
  })
  const { output } = Array.isArray(result) ? result[0] : result
  const js = output.find(file => file.type === 'chunk' && file.isEntry)
  const css = output.find(file => file.fileName.endsWith('.css'))
  if (output.length !== 2 || !js || !css || js.imports.length || js.dynamicImports.length ||
      /<\/script/i.test(js.code) || /<\/style/i.test(css.source)) {
    throw new Error('Expected one self-contained offline script and stylesheet')
  }
  const icon = Buffer.from(read('../public/favicon.svg')).toString('base64')
  return read('../src/offline/entry.html')
    .replace('__ICON__', 'data:image/svg+xml;base64,' + icon)
    .replace('__MESSAGES__', () => JSON.stringify(labels).replaceAll('<', '\\u003c'))
    .replace('__STYLE__', () => css.source)
    .replace('__JS__', () => js.code)
}

// The fallback is a self-contained document, never the application index.html.
// Pin its contents so even a 200 SPA rewrite cannot be installed as a fallback.
export function offlineFiles(page, entry) {
  const worker = read('../src/offline/worker.js')
  const files = {}
  let release = null
  if (page) {
    const version = digest(entry + worker + page).slice(0, 20)
    const path = `/offline/${version}/`
    files[path.slice(1) + 'index.html'] = page
    release = { version, path, integrity: 'sha256-' + digest(page, 'base64') }
  }
  // Always publish the same script URL. An off build retires existing installs.
  files['poke-offline-sw.js'] = `const RELEASE = ${JSON.stringify(release)}\n${worker}`
  return files
}

export function offlinePlugin(env) {
  return {
    name: 'poke-offline',
    apply: 'build',
    async generateBundle(_options, bundle) {
      const entry = Object.values(bundle).filter(file => file.isEntry).map(file => file.fileName).sort().join(',')
      const page = env.VITE_OFFLINE === 'on' ? await buildOfflinePage(env.VITE_OFFLINE_DAMAGE === 'preview') : null
      for (const [fileName, source] of Object.entries(offlineFiles(page, entry))) {
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
  }
}
