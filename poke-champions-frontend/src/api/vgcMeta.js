import axios from 'axios'
import { cachedRequest } from './cache'

function metaBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/meta` : '/api/meta'
}

const metaClient = axios.create({
  baseURL: metaBaseURL(),
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY ? { 'X-Api-Key': import.meta.env.VITE_API_KEY } : {},
})

export const META_SOURCE = import.meta.env.VITE_META_SOURCE || 'limitless'
export const DEFAULT_BATTLE_MODE = import.meta.env.VITE_META_BATTLE_MODE || 'double'

export function isOpggMetaSource() {
  return String(META_SOURCE).toLowerCase() !== 'limitless'
}

/** 排位快照的資料來源名稱與連結（後端 /api/meta/ranked 回傳 sourceLabel / sourceUrl）。 */
export function rankedSourceLabel(meta) {
  return meta?.sourceLabel || 'OP.GG'
}

export function rankedSourceUrl(meta) {
  return meta?.sourceUrl || 'https://op.gg/pokemon-champions'
}

export function normalizeBattleMode(raw, fallback = DEFAULT_BATTLE_MODE) {
  const v = String(raw || '').trim().toLowerCase()
  if (v.startsWith('single') || v === 'sb' || v === 's') return 'single'
  if (v.startsWith('double') || v === 'db' || v === 'd') return 'double'
  return fallback === 'single' ? 'single' : 'double'
}

function rankedParams(params = {}) {
  return {
    battleMode: normalizeBattleMode(params.battleMode || params.format),
    speciesId: params.speciesId,
    compact: params.compact,
  }
}

/** MetaRoll（metaroll.app）雙打：性格、能力點配置、對戰相性。無資料時回傳含 message 的物件。 */
export function fetchMetaRollSpecies(speciesId) {
  const path = `/metaroll/species/${encodeURIComponent(speciesId)}`
  return cachedRequest(path, () => metaClient.get(path), 120_000).then(r => r.data)
}

/** Champions BSS 單打性格與配點，使用 Smogon 每月 Showdown 加權統計。 */
export function fetchSinglesSpreads(speciesId) {
  const path = `/smogon/singles/${encodeURIComponent(speciesId)}/spreads`
  return cachedRequest(path, () => metaClient.get(path), 120_000).then(r => r.data)
}

export const SMOGON_SOURCE = { label: 'Smogon · Showdown', url: 'https://www.smogon.com/stats/' }
export const METAROLL_SOURCE = { label: 'MetaRoll', url: 'https://metaroll.app' }

export const vgcMetaApi = {
  // The tournament feed does not identify the active ranked season.
  getRankedSeason: async () => {
    const { data } = await metaClient.get('/ranked', { params: { battleMode: 'double', compact: true } })
    return data?.battleMode === 'double' ? data.season : null
  },

  /**
   * @param {{ format?: string, battleMode?: string, speciesId?: string, compact?: boolean }} params
   */
  getSnapshot: (params) => {
    if (!isOpggMetaSource()) {
      return metaClient.get('/vgc', { params })
    }
    return metaClient.get('/ranked', { params: rankedParams(params) })
  },

  /**
   * @param {{ format?: string, page?: number, size?: number }} params
   */
  listTournaments: (params) => metaClient.get('/vgc/tournaments', { params }),

  /**
   * @param {string} tournamentId
   * @param {{ format?: string }} params
   */
  getTournamentDetail: (tournamentId, params) =>
    metaClient.get(`/vgc/tournaments/${encodeURIComponent(tournamentId)}`, { params }),

  /**
   * @param {{
   *  format?: string,
   *  battleMode?: string,
   *  speciesIds: string[],
   *  topMoves?: number,
   *  topItems?: number,
   *  topAbilities?: number,
   * }} payload
   */
  getSpeciesBatch: (payload) => {
    if (!isOpggMetaSource()) {
      return metaClient.post('/vgc/species-batch', payload)
    }
    const { format, battleMode, ...rest } = payload || {}
    return metaClient.post('/ranked/species-batch', {
      ...rest,
      battleMode: normalizeBattleMode(battleMode || format),
    })
  },

  /**
   * Limitless 賽事隊伍採用率（輕量，只有 speciesBring）。積分來源的雙打排名也會用來並列顯示。
   * @param {{ format?: string }} params
   */
  getTournamentBring: (params) => metaClient.get('/vgc/bring', { params }),

  /** 全環境招式使用率（來源 Smogon 每月統計，Showdown 上的 Champions 對戰）。 */
  getSmogonMoves: (params) => metaClient.get('/smogon/moves', { params }),

  /** 單打／雙打最強訓練家分數線（來源 OP.GG；分數為顯示值 ×1000）。 */
  getRankedCutoffs: () => metaClient.get('/ranked/cutoffs'),

  /**
   * 排位配招變化：最新 Battle Data 快照 vs N 天前（後台每週資訊圖用）。
   * @param {{ battleMode?: string, days?: number, top?: number, threshold?: number, limit?: number }} params
   */
  getRankedChanges: (params = {}) =>
    metaClient.get('/ranked/changes', {
      params: { ...params, battleMode: normalizeBattleMode(params.battleMode) },
    }),
}
