/**
 * 選出畫面截圖 → 對手 6 隻（瀏覽器端）：讀圖、載入圖示特徵庫、對回名冊。
 * 圖片只在使用者的瀏覽器裡處理，不會上傳。
 */
import { decodeFeature, recognizeOpponentTeam } from './screenshotTeam'

const LIBRARY_URL = '/data/champions-icon-features.json'
/** 太大的圖先縮小，避免手機記憶體吃緊；選出畫面的卡片在這個寬度下仍有約 140px */
const MAX_WIDTH = 2800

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

export async function readImageFile(file) {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, MAX_WIDTH / bitmap.width)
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
