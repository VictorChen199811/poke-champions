/**
 * 分享卡片的產圖流程：把寶可夢與道具圖轉成 data URL、用 html2canvas 截圖、儲存或分享。
 * 每個外部請求都有逾時；圖抓不到時回傳 null，卡片照樣輸出（該格沒有圖）。
 */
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

/** 回傳與卡片成員同索引的 { art, itemArt }（各為 data URL 或 null 的陣列） */
export async function loadCardArt(cardMembers) {
  const [art, itemArt] = await Promise.all([
    Promise.all(cardMembers.map((m) => (m ? loadPokemonArt(m.pokemon) : null))),
    Promise.all(cardMembers.map((m) => (m ? loadItemArt(m.heldItem) : null))),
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

/** 把卡片元素截成 PNG Blob（2 倍解析度，2400×1350） */
export async function renderCardBlob(el) {
  // 日文、中文字型是依字元範圍分段載入的，先等卡片上用到的字都載完再截圖
  try {
    await withTimeout(document.fonts?.ready ?? Promise.resolve(), 5000)
  } catch { /* 字型等太久就用現有字型 */ }

  const render = (async () => {
    const { default: html2canvas } = await import('html2canvas')
    const canvas = await html2canvas(el, {
      scale: 2,
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      windowWidth: CARD_WIDTH,
      windowHeight: CARD_HEIGHT,
      backgroundColor: '#14162e',
      useCORS: false,
      logging: false,
    })
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas.toBlob returned null'))), 'image/png')
    })
  })()
  return withTimeout(render, RENDER_TIMEOUT_MS)
}

function isTouchDevice() {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
}

/**
 * 儲存圖片。手機優先用系統分享面板（iOS Safari 與 App 內建瀏覽器的 <a download> 常常沒反應），
 * 其餘用下載連結。回傳 'shared' | 'downloaded' | 'cancelled'。
 * text、url 有給的話會連同圖片交給分享面板（例如選 X 時自動帶入投稿文字與隊伍連結）。
 */
export async function saveImageBlob(blob, fileName, { text = '', url = '' } = {}) {
  if (isTouchDevice() && typeof File !== 'undefined' && navigator.canShare) {
    const file = new File([blob], fileName, { type: 'image/png' })
    if (navigator.canShare({ files: [file] })) {
      try {
        const data = { files: [file] }
        if (text) data.text = text
        if (url) data.url = url
        await navigator.share(data)
        return 'shared'
      } catch (err) {
        if (err?.name === 'AbortError') return 'cancelled'
        // 其他錯誤（權限、不支援）改用下載
      }
    }
  }
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  setTimeout(() => {
    document.body.removeChild(link)
    URL.revokeObjectURL(objectUrl)
  }, 1000)
  return 'downloaded'
}
