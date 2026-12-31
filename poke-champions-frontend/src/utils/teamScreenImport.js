/**
 * 隊伍畫面截圖（能力／能力值兩個分頁）→ 6 隻的完整配置。瀏覽器端執行：
 * 圖片不上傳；第一次使用時會從 CDN 下載文字辨識引擎（tesseract.js）與語言資料，之後由瀏覽器快取。
 *
 * - 能力值分頁：讀 6 項數值與能力點，反推是哪一隻、性格、能力點（最準）
 * - 能力分頁：讀特性、道具、4 招，再對照那一隻可學的招式與特性
 * - 只給能力分頁時，用左上角的圖示加上特性文字判斷是哪一隻
 */
import { loadIconLibrary, readImageFile } from './screenshotImport'
import {
  STAT_ORDER,
  bestTextMatch,
  detectTeamCards,
  fieldCrops,
  iconScores,
  matchMoves,
  natureFromSolved,
  parseNumber,
  pointsFromSolved,
  rankSpeciesByStats,
  teamCardIconFeature,
  textSimilarity,
} from './teamScreen'

/** 遊戲語言 → tesseract 語言代碼 */
export const OCR_LANGS = { ja: 'jpn', 'zh-TW': 'chi_tra', en: 'eng' }

const workers = new Map()
async function getWorker(lang, params) {
  const key = `${lang}:${JSON.stringify(params)}`
  if (!workers.has(key)) {
    const pending = (async () => {
      const { createWorker } = await import('tesseract.js')
      const worker = await createWorker(lang, 1)
      await worker.setParameters(params)
      return worker
    })().catch((e) => {
      // Closing and reopening the dialog may already have started another scan.
      if (workers.get(key) === pending) workers.delete(key)
      throw e
    })
    workers.set(key, pending)
  }
  return workers.get(key)
}

/** 用完就關掉，釋放記憶體（手機上 worker 很吃記憶體） */
export async function releaseOcr() {
  const list = [...workers.values()]
  workers.clear()
  await Promise.all(list.map(async (p) => {
    try { (await p).terminate() } catch { /* 已經失敗的 worker 不用關 */ }
  }))
}

function toImageData(img) {
  return new ImageData(img.data, img.width, img.height)
}

async function ocr(worker, img, signal) {
  signal?.throwIfAborted()
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  canvas.getContext('2d').putImageData(toImageData(img), 0, 0)
  const { data } = await worker.recognize(canvas)
  return (data.text || '').trim()
}

/** 自己的隊伍一律放原種（Mega 由道具決定） */
function baseRoster(allPokemon) {
  return allPokemon.filter((p) => !/-mega(-[xyz])?$/.test(p.apiName) && !p.isMega && !p.mega)
}

/**
 * @param {(File|ImageData)[]} files 1～2 張截圖或已解碼的圖（依能力、能力值的順序；頁籤顏色會再確認一次）
 * @param {object} ctx
 *   allPokemon：完整名冊（含種族值）
 *   allItems：道具清單
 *   gameLang：'ja' | 'zh-TW' | 'en'（截圖上的遊戲語言）
 *   getMoves(apiName) / getAbilities(apiName)：取可學招式、特性（回傳陣列）
 *   onProgress(step, total)
 * @returns {Promise<{ slots: object[], screens: string[] } | null>} null：兩張都不是隊伍畫面
 */
export async function readTeamScreens(files, ctx) {
  const { allPokemon, allItems, gameLang = 'ja', getMoves, getAbilities, onProgress = () => {}, signal } = ctx
  signal?.throwIfAborted()
  const images = await Promise.all(files.map((f) => (f instanceof Blob ? readImageFile(f) : f)))
  signal?.throwIfAborted()
  const found = images
    .map((image) => ({ image, detected: detectTeamCards(image) }))
    .filter((x) => x.detected)
  if (!found.length) return null
  // 頁籤顏色判斷不出來時，依序當作能力分頁、能力值分頁
  let status = found.find((x) => x.detected.screen === 'status') || null
  let ability = found.find((x) => x.detected.screen === 'ability') || null
  for (const x of found) {
    if (x === status || x === ability) continue
    if (!ability) ability = x
    else if (!status) status = x
  }

  const roster = baseRoster(allPokemon)
  const library = await loadIconLibrary()
  signal?.throwIfAborted()
  const rosterIds = new Set(roster.map((p) => p.apiName))
  const byApi = new Map(roster.map((p) => [p.apiName, p]))

  const totalSteps = (status ? 6 : 0) + (ability ? 6 : 0) + 6
  let step = 0
  const tick = () => onProgress(++step, totalSteps)

  const numWorker = status ? await getWorker('eng', { tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' }) : null
  signal?.throwIfAborted()
  const textWorker = ability ? await getWorker(OCR_LANGS[gameLang] || 'jpn', { tessedit_pageseg_mode: '7' }) : null

  const slots = []
  for (let k = 0; k < 6; k++) {
    signal?.throwIfAborted()
    // 1. 圖示（兩張都有，哪張都可以）
    const iconSource = ability || status
    const icons = iconScores(teamCardIconFeature(iconSource.image, iconSource.detected.cards[k]), library, rosterIds)

    // 2. 能力值 → 種族、性格、能力點
    let statRank = []
    if (status) {
      const crops = fieldCrops(status.image, status.detected.cards[k], 'status')
      const reads = {}
      for (const key of STAT_ORDER) {
        reads[key] = {
          value: parseNumber(await ocr(numWorker, crops[`${key}Value`], signal)),
          points: parseNumber(await ocr(numWorker, crops[`${key}Points`], signal)) ?? 0,
        }
      }
      statRank = rankSpeciesByStats(reads, roster)
      tick()
    }

    // 3. 能力分頁的文字
    let texts = null
    if (ability) {
      const crops = fieldCrops(ability.image, ability.detected.cards[k], 'ability')
      texts = {}
      for (const name of ['ability', 'item', 'move1', 'move2', 'move3', 'move4']) texts[name] = await ocr(textWorker, crops[name], signal)
      tick()
    }

    // 4. 決定是哪一隻
    let candidates
    if (statRank.length) {
      const topScore = statRank[0].score
      candidates = statRank
        .filter((r) => r.score >= topScore - 0.5)
        .map((r) => ({ pokemon: r.pokemon, solved: r.solved, score: r.score + (icons.get(r.pokemon.apiName) ?? 0) }))
    } else {
      candidates = [...icons]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id, score]) => ({ pokemon: byApi.get(id), solved: null, score }))
        .filter((c) => c.pokemon)
    }
    // 特性文字能幫忙分辨同種不同型態、或只有圖示時的候補
    const abilityLists = new Map()
    if (texts?.ability && candidates.length > 1) {
      for (const c of candidates.slice(0, 4)) {
        signal?.throwIfAborted()
        const list = await safeList(getAbilities, c.pokemon.apiName)
        abilityLists.set(c.pokemon.apiName, list)
        const hit = bestTextMatch(texts.ability, list)
        if (hit) c.score += hit.score * 0.8
      }
    }
    candidates.sort((a, b) => b.score - a.score)
    const top = candidates[0]
    const second = candidates[1]
    const confident = Boolean(top) && (statRank.length ? (statRank[0].score >= 5) : top.score >= 0.9) &&
      (!second || top.score - second.score >= 0.15)

    // 5. 對照那一隻的招式、特性、道具
    let moves = [null, null, null, null]
    let abilityEntry = null
    let item = null
    if (top && texts) {
      signal?.throwIfAborted()
      const [learnable, abilities] = await Promise.all([
        safeList(getMoves, top.pokemon.apiName),
        abilityLists.get(top.pokemon.apiName) || safeList(getAbilities, top.pokemon.apiName),
      ])
      moves = matchMoves([texts.move1, texts.move2, texts.move3, texts.move4], learnable)
      abilityEntry = bestTextMatch(texts.ability, abilities, 0.4)?.entry || null
      item = bestTextMatch(texts.item, allItems, 0.5)?.entry || null
    }
    tick()

    slots.push({
      pokemon: top?.pokemon || null,
      confident,
      candidates: candidates.slice(0, 5).map((c) => c.pokemon),
      ability: abilityEntry,
      item,
      moves,
      nature: top?.solved ? natureFromSolved(top.solved) : null,
      statPoints: top?.solved ? pointsFromSolved(top.solved) : null,
    })
  }
  signal?.throwIfAborted()
  return { slots, screens: [ability && 'ability', status && 'status'].filter(Boolean) }
}

async function safeList(fn, apiName) {
  try {
    const list = await fn(apiName)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export { textSimilarity }
