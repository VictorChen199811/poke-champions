/**
 * 分享卡片的產圖流程：把寶可夢與道具圖轉成 data URL、繪製 PNG、儲存或分享。
 * 每個外部請求都有逾時；圖抓不到時回傳 null，卡片照樣輸出（該格沒有圖）。
 */
import { nativeShare } from './share'
import { getItemImageUrls } from './itemImage'
import { needsFormLookup, CARD_WIDTH, CARD_HEIGHT } from './teamShareCard'

const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'
const FETCH_TIMEOUT_MS = 8000
const RENDER_TIMEOUT_MS = 20000

/** url → Promise<dataUrl|null>；同一張圖在這次造訪內只抓一次 */
const dataUrlCache = new Map()

async function fetchWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { mode: 'cors', signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}

function fetchDataUrl(url) {
  if (!url) return Promise.resolve(null)
  if (!dataUrlCache.has(url)) {
    const pending = (async () => {
      try {
        const res = await fetchWithTimeout(url)
        if (!res.ok) return null
        return await blobToDataUrl(await res.blob())
      } catch {
        return null
      }
    })()
    dataUrlCache.set(url, pending)
    // 失敗的不留在快取，下次重試
    pending.then((value) => { if (!value) dataUrlCache.delete(url) })
  }
  return dataUrlCache.get(url)
}

async function firstDataUrl(urls) {
  for (const url of urls) {
    const dataUrl = await fetchDataUrl(url)
    if (dataUrl) return dataUrl
  }
  return null
}

/** Mega 與其他型態：用 apiName 向 PokeAPI 查出該型態的圖片網址 */
async function lookupFormArtUrls(apiName) {
  try {
    const res = await fetchWithTimeout(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(apiName)}`)
    if (!res.ok) return []
    const data = await res.json()
    return [
      data.sprites?.other?.['official-artwork']?.front_default,
      data.sprites?.other?.home?.front_default,
      data.sprites?.front_default,
    ].filter(Boolean)
  } catch {
    return []
  }
}

export async function loadPokemonArt(pokemon) {
  if (!pokemon) return null
  const dex = Number(pokemon.nationalDexNumber)
  const baseUrls = Number.isFinite(dex) && dex > 0
    ? [`${SPRITES}/other/official-artwork/${dex}.png`, `${SPRITES}/${dex}.png`]
    : []
  if (needsFormLookup(pokemon) && pokemon.apiName) {
    const formArt = await firstDataUrl(await lookupFormArtUrls(pokemon.apiName))
    if (formArt) return formArt
  }
  return firstDataUrl(baseUrls)
}

export function loadItemArt(item) {
  return item ? firstDataUrl(getItemImageUrls(item)) : Promise.resolve(null)
}

async function decodeArt(url) {
  if (!url) return null
  const image = new Image()
  image.src = url
  try {
    await withTimeout(image.decode(), FETCH_TIMEOUT_MS)
    return image
  } catch {
    return null
  }
}

export async function loadCardArt(cardMembers) {
  const [art, itemArt] = await Promise.all([
    Promise.all(cardMembers.map(m => m && loadPokemonArt(m.pokemon).then(decodeArt))),
    Promise.all(cardMembers.map(m => m && loadItemArt(m.heldItem).then(decodeArt))),
  ])
  return { art, itemArt }
}

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('share card render timed out')), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** 直接繪製 2 倍解析度的 PNG，避免截圖時遺失斜切、網點與立繪描邊。 */
export async function renderCardBlob(options) {
  const render = async () => {
    const { drawTeamShareCard } = await import('./drawTeamShareCard')
    // Canvas 文字不會自動觸發網頁字型下載。
    try {
      await withTimeout(document.fonts.load('italic 900 34px "Barlow Condensed"', 'POKÉ CHAMPIONS'), 3000)
    } catch { /* 離線或字型逾時則使用系統字型 */ }

    const canvas = document.createElement('canvas')
    canvas.width = CARD_WIDTH * 2
    canvas.height = CARD_HEIGHT * 2
    try {
      const ctx = canvas.getContext('2d')
      ctx.scale(2, 2)
      drawTeamShareCard(ctx, options)
      return await new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png')
      })
    } finally {
      // Safari 會限制所有 canvas 的記憶體用量，切版後立即釋放。
      canvas.width = canvas.height = 0
    }
  }
  return withTimeout(render(), RENDER_TIMEOUT_MS)
}

// Probe the exact payload. Some devices accept a PNG but reject files with URLs.
export function imageShareData(blob, fileName, url = '') {
  if (!blob || typeof File !== 'function' || typeof navigator === 'undefined' ||
      typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return null
  try {
    const data = { files: [new File([blob], fileName, { type: 'image/png' })] }
    if (url) data.url = url
    return navigator.canShare(data) ? data : null
  } catch {
    return null
  }
}

export function downloadImageBlob(blob, fileName) {
  const link = document.createElement('a')
  const objectUrl = URL.createObjectURL(blob)
  try {
    link.href = objectUrl
    link.download = fileName
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
  return 'downloaded'
}

// Admin weekly cards retain the existing single-action mobile flow.
export async function saveImageBlob(blob, fileName) {
  const data = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
    && imageShareData(blob, fileName)
  if (data) {
    const result = await nativeShare(data)
    if (result !== 'unsupported') return result
  }
  return downloadImageBlob(blob, fileName)
}
