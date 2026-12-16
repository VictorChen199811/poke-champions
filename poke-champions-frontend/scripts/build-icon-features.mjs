/**
 * 由 Pokémon Champions 遊戲內圖示算出截圖辨識用的特徵檔。
 *
 *   node scripts/build-icon-features.mjs <圖示資料夾>
 *
 * 圖示來源：WikiDex「Categoría:Iconos de Pokémon de Pokémon Champions」（128×128 PNG，
 * 檔名如 Arbok_icono_Champions.png，下載後去掉 _icono_Champions 也可）。
 * 只輸出縮小後的特徵（public/data/champions-icon-features.json），不把圖示本身放進網站。
 */
import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { FEATURE_SIZE, encodeFeature, iconFeature } from '../src/utils/screenshotTeam.js'

const FORMS = {
  'aegislash escudo': 'aegislash-shield',
  'aegislash filo': 'aegislash-shield',
  'rotom calor': 'rotom-heat',
  'rotom lavado': 'rotom-wash',
  'rotom frío': 'rotom-frost',
  'rotom ventilador': 'rotom-fan',
  'rotom corte': 'rotom-mow',
  'tauros de paldea combatiente': 'tauros-paldea-combat-breed',
  'tauros de paldea ardiente': 'tauros-paldea-blaze-breed',
  'tauros de paldea acuática': 'tauros-paldea-aqua-breed',
  'lycanroc diurno': 'lycanroc-midday',
  'lycanroc nocturno': 'lycanroc-midnight',
  'lycanroc crepuscular': 'lycanroc-dusk',
  gourgeist: 'gourgeist-average',
  'gourgeist pequeña': 'gourgeist-small',
  'gourgeist grande': 'gourgeist-large',
  'gourgeist enorme': 'gourgeist-super',
  'tatsugiri curvada': 'tatsugiri-curly',
  'tatsugiri lánguida': 'tatsugiri-droopy',
  'tatsugiri recta': 'tatsugiri-stretchy',
  'palafin ingenua': 'palafin-zero',
  'palafin heroica': 'palafin-hero',
  'maushold familia de cuatro': 'maushold-family-of-four',
  'maushold familia de tres': 'maushold-family-of-three',
  'squawkabilly verde': 'squawkabilly-green-plumage',
  'squawkabilly amarillo': 'squawkabilly-yellow-plumage',
  'squawkabilly azul': 'squawkabilly-blue-plumage',
  'squawkabilly blanco': 'squawkabilly-white-plumage',
  'toxtricity aguda': 'toxtricity-amped',
  'toxtricity grave': 'toxtricity-low-key',
  'indeedee macho': 'indeedee-male',
  'indeedee hembra': 'indeedee-female',
  meowstic: 'meowstic-male',
  'meowstic hembra': 'meowstic-female',
  basculegion: 'basculegion-male',
  'basculegion hembra': 'basculegion-female',
  pyroar: 'pyroar-male',
  'pyroar hembra': 'pyroar-male',
  'floette eterna': 'floette-eternal',
  mimikyu: 'mimikyu-disguised',
  morpeko: 'morpeko-full-belly',
  'morpeko voraz': 'morpeko-full-belly',
}
/** 外觀不同但對戰上視為同一隻的花色／造型 */
const SAME_SPECIES = ['furfrou', 'vivillon', 'alcremie', 'florges', 'castform']
const REGIONS = { alola: 'alola', hisui: 'hisui', galar: 'galar' }

export function iconNameToApiName(fileName) {
  let name = decodeURIComponent(fileName)
    .replace(/\.png$/i, '')
    .replace(/_icono_Champions/i, '')
    .replace(/_/g, ' ')
    .replace(/[’']/g, '')
    .toLowerCase()
    .trim()
  let mega = ''
  const megaMatch = name.match(/^mega-(.+?)(?: ([xyz]))?$/)
  if (megaMatch) {
    name = megaMatch[1]
    mega = megaMatch[2] ? `-mega-${megaMatch[2]}` : '-mega'
    return name.replace(/\s+/g, '-') + mega
  }
  if (FORMS[name]) return FORMS[name]
  const region = name.match(/^(.+) de (alola|hisui|galar)$/)
  if (region) return `${region[1]}-${REGIONS[region[2]]}`
  const base = name.split(' ')[0]
  if (SAME_SPECIES.includes(base)) return base
  return name.replace(/\. /g, '-').replace(/\s+/g, '-')
}

function main() {
  const dir = process.argv[2]
  if (!dir) {
    console.error('usage: node scripts/build-icon-features.mjs <icon-dir>')
    process.exit(1)
  }
  const items = []
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort()) {
    const png = PNG.sync.read(fs.readFileSync(path.join(dir, file)))
    const feature = iconFeature({ width: png.width, height: png.height, data: png.data })
    if (!feature) continue
    items.push([iconNameToApiName(file), encodeFeature(feature.near), encodeFeature(feature.red)])
  }
  const out = path.resolve('public/data/champions-icon-features.json')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify({ size: FEATURE_SIZE, items }))
  console.log(`${items.length} icons → ${out} (${fs.statSync(out).size} bytes)`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
