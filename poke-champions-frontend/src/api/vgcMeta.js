import axios from 'axios'

function metaBaseURL() {
  const root = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
  return root ? `${root}/api/meta` : '/api/meta'
}

const metaClient = axios.create({
  baseURL: metaBaseURL(),
  timeout: 30000,
  headers: import.meta.env.VITE_API_KEY ? { 'X-Api-Key': import.meta.env.VITE_API_KEY } : {},
})

export const vgcMetaApi = {
  /**
   * @param {{ format?: string, speciesId?: string, compact?: boolean }} params
   */
  getSnapshot: (params) => metaClient.get('/vgc', { params }),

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
   *  speciesIds: string[],
   *  topMoves?: number,
   *  topItems?: number,
   *  topAbilities?: number,
   * }} payload
   */
  getSpeciesBatch: (payload) => metaClient.post('/vgc/species-batch', payload),
}
