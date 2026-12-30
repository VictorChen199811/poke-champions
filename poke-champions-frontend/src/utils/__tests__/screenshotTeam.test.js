import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { decodeFeature, detectOpponentCards, encodeFeature, readCardTypes, recognizeOpponentTeam } from '../screenshotTeam'
import { iconNameToApiName } from '../../../scripts/build-icon-features.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const readPng = (file) => {
  const png = PNG.sync.read(fs.readFileSync(file))
  return { width: png.width, height: png.height, data: png.data }
}
// 實際的選出畫面截圖（雙打，iPhone 截圖縮到 1920 寬後只裁對手那一欄）
const screenshot = readPng(path.join(here, 'fixtures/team-preview-opponents.png'))
const featureFile = JSON.parse(fs.readFileSync(path.join(here, '../../../public/data/champions-icon-features.json'), 'utf8'))
const library = featureFile.items.map(([id, near, red]) => ({
  id,
  feature: { near: decodeFeature(near, featureFile.size), red: decodeFeature(red, featureFile.size) },
}))
const TYPES = {
  'toxtricity-low-key': ['electric', 'poison'], 'toxtricity-amped': ['electric', 'poison'],
  incineroar: ['fire', 'dark'], virizion: ['grass', 'fighting'], corviknight: ['flying', 'steel'],
  latios: ['dragon', 'psychic'], latias: ['dragon', 'psychic'], greninja: ['water', 'dark'],
}

describe('screenshotTeam', () => {
  it('finds six evenly spaced opponent cards', () => {
    const boxes = detectOpponentCards(screenshot)
    expect(boxes).toHaveLength(6)
    const pitch = boxes[1].top - boxes[0].top
    expect(pitch).toBeGreaterThan(boxes[0].height)
    boxes.forEach((b, i) => expect(b.top - boxes[0].top).toBeCloseTo(i * pitch, -1))
  })

  it('keeps the full card width when icons obscure the same columns in an uncropped preview', () => {
    const frame = new PNG({ width: 1920, height: 884 })
    const x = 1380
    const y = 40
    PNG.bitblt(screenshot, frame, 0, 0, screenshot.width, screenshot.height, x, y)
    // 六張圖示重疊的欄位只剩約 24% 的整張圖高是底色。
    for (const card of detectOpponentCards(screenshot)) {
      const top = y + card.top
      for (let row = top; row < top + 58; row++) {
        const start = (row * frame.width + x + card.left + 78) * 4
        frame.data.fill(0, start, start + 38 * 4)
      }
    }
    const cards = detectOpponentCards(frame)
    expect(cards).toHaveLength(6)
    expect(cards[0]).toMatchObject({ left: x + 71, width: 243, top: y + 61 })
  })

  it('reads the type badges on each card', () => {
    const boxes = detectOpponentCards(screenshot)
    expect(boxes.map((b) => readCardTypes(screenshot, b))).toEqual([
      ['electric', 'poison'], ['fire', 'dark'], ['grass', 'fighting'], ['flying', 'steel'], ['dragon', 'psychic'], ['water', 'dark'],
    ])
  })

  it('recognizes every opponent from the icon library', () => {
    const result = recognizeOpponentTeam(screenshot, library, { typesOf: (id) => TYPES[id] || null })
    expect(result.picks.map((p) => p.id)).toEqual(['toxtricity-low-key', 'incineroar', 'virizion', 'corviknight', 'latios', 'greninja'])
  })

  it('still recognizes the shapes without type hints', () => {
    const ids = recognizeOpponentTeam(screenshot, library).picks.map((p) => p.id)
    expect(ids.filter((id, i) => id === ['toxtricity-low-key', 'incineroar', 'virizion', 'corviknight', 'latios', 'greninja'][i]).length).toBeGreaterThanOrEqual(5)
  })

  it('returns null when there is no team preview', () => {
    const blank = { width: 200, height: 120, data: new Uint8ClampedArray(200 * 120 * 4).fill(30) }
    expect(recognizeOpponentTeam(blank, library)).toBeNull()
  })

  it('round-trips encoded features', () => {
    const [, near] = featureFile.items[0]
    expect(encodeFeature(decodeFeature(near, featureFile.size))).toBe(near)
  })
})

describe('iconNameToApiName', () => {
  it.each([
    ['Arbok_icono_Champions.png', 'arbok'],
    ['Mega-Charizard_X_icono_Champions.png', 'charizard-mega-x'],
    ['Mega-Absol_Z.png', 'absol-mega-z'],
    ['Mega-Meowstic.png', 'meowstic-mega'],
    ['Arcanine_de_Hisui.png', 'arcanine-hisui'],
    ['Rotom_fr%C3%ADo.png', 'rotom-frost'],
    ['Tauros_de_Paldea_acu%C3%A1tica.png', 'tauros-paldea-aqua-breed'],
    ['Basculegion_icono_Champions_hembra.png', 'basculegion-female'],
    ['Vivillon_jungla.png', 'vivillon'],
    ['Farfetch%E2%80%99d.png', 'farfetchd'],
    ['Mr._Rime.png', 'mr-rime'],
    ['Kommo-o.png', 'kommo-o'],
  ])('%s → %s', (file, apiName) => {
    expect(iconNameToApiName(file)).toBe(apiName)
  })
})
