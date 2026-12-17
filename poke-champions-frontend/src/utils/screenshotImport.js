/**
 * 選出畫面截圖 → 對手 6 隻／自己 6 隻（瀏覽器端）：讀圖、載入圖示特徵庫、對回名冊。
 * 圖片只在使用者的瀏覽器裡處理，不會上傳。
 */
import { decodeFeature, recognizeOpponentTeam, recognizeOwnTeam } from './screenshotTeam'

const LIBRARY_URL = '/data/champions-icon-features.json'
/** 太大的圖先縮小，避免手機記憶體吃緊；選出畫面的卡片在這個寬度下仍有約 140px */
const MAX_WIDTH = 2800
/** 自己那一欄的圖示比較小，實測縮到 1920 寬比原尺寸更穩（iPhone 2622 寬截圖：拉帝亞斯 0.41 → 0.75） */
const OWN_MAX_WIDTH = 1920

let libraryPromise = null
export function loadIconLibrary() {
  if (!libraryPromise) {
    libraryPromise = fetch(LIBRARY_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then(({ size, items }) => items.map(([id, near, red]) => ({
        id,
        feature: { near: decodeFeature(near, size), red: decodeFeature(red, size) },
      })))
      .catch((err) => {
        libraryPromise = null
        throw err
      })
  }
  return libraryPromise
}

export async function readImageFile(file, maxWidth = MAX_WIDTH) {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, maxWidth / bitmap.width)
    const width = Math.round(bitmap.width * scale)
    const height = Math.round(bitmap.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(bitmap, 0, 0, width, height)
    return ctx.getImageData(0, 0, width, height)
  } finally {
    bitmap.close?.()
  }
}

/** 圖示庫的 id 對到名冊；Mega 型態換成原種（對手的 Mega 由道具推定） */
export function rosterPokemonFor(id, roster) {
  if (!id) return null
  const exact = roster.find((p) => p.apiName === id)
  if (exact) return exact
  const base = id.replace(/-mega(-[xyz])?$/, '')
  return roster.find((p) => p.apiName === base) || null
}

/**
 * @param {File} file
 * @param {object[]} allPokemon 完整名冊（含 Mega，用來查屬性）
 * @param {object[]} roster 可選的對手名冊（不含 Mega）
 * @returns {Promise<{ slots: { pokemon: object|null, confident: boolean }[] } | null>} null 表示找不到選出畫面
 */
export async function recognizeScreenshot(file, allPokemon, roster, resolveTypes) {
  const [image, library] = await Promise.all([readImageFile(file), loadIconLibrary()])
  const byApi = new Map(allPokemon.map((p) => [p.apiName, p]))
  const typesOf = (id) => {
    const p = byApi.get(id) || rosterPokemonFor(id, allPokemon)
    return p ? resolveTypes(p) : null
  }
  const allowedIds = new Set(library.map((x) => x.id).filter((id) => rosterPokemonFor(id, allPokemon)))
  const result = recognizeOpponentTeam(image, library, { typesOf, allowedIds })
  if (!result) return null
  return {
    slots: result.picks.map((pick) => ({
      pokemon: rosterPokemonFor(pick.id, roster),
      confident: Boolean(pick.confident),
    })),
  }
}

/** 自己的隊伍一律放原種（Mega 由組隊時帶的超級石決定） */
export function ownRosterPokemonFor(id, allPokemon) {
  if (!id) return null
  const base = id.replace(/-mega(-[xyz])?$/, '')
  return allPokemon.find((p) => p.apiName === base) || allPokemon.find((p) => p.apiName === id) || null
}

/**
 * 讀自己的 6 隻（選出畫面左側那一欄）。
 * @returns {Promise<{ slots: { pokemon: object|null, confident: boolean, candidates: object[] }[] } | null>}
 *   candidates：前幾名候補（名冊物件），讓使用者在沒把握時改選
 */
export async function recognizeOwnScreenshot(file, allPokemon) {
  const [image, library] = await Promise.all([readImageFile(file, OWN_MAX_WIDTH), loadIconLibrary()])
  const allowedIds = new Set(library.map((x) => x.id).filter((id) => ownRosterPokemonFor(id, allPokemon)))
  const result = recognizeOwnTeam(image, library, { allowedIds })
  if (!result) return null
  return {
    slots: result.picks.map((pick) => {
      const seen = new Set()
      const candidates = []
      for (const c of pick.candidates) {
        const p = ownRosterPokemonFor(c.id, allPokemon)
        if (p && !seen.has(p.apiName)) {
          seen.add(p.apiName)
          candidates.push(p)
        }
      }
      return { pokemon: ownRosterPokemonFor(pick.id, allPokemon), confident: Boolean(pick.confident), candidates }
    }),
  }
}
