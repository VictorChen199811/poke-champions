import { rosterAdminClient as rosterClient } from './client'

export const rosterAdminApi = {
  getHealth: () => rosterClient.get('/health'),
  scrape: (pageId = '776') => rosterClient.post('/scrape', null, { params: { pageId } }),
  syncStats: () => rosterClient.post('/sync-stats'),
  fullSync: (pageId = '776') => rosterClient.post('/full-sync', null, { params: { pageId } }),
  applyDataFixes: () => rosterClient.post('/apply-data-fixes'),
  syncTypes: () => rosterClient.post('/sync-types'),
  syncMoves: () => rosterClient.post('/sync-moves'),
  syncPokemonMoves: (forceRefresh = false) =>
    rosterClient.post('/sync-pokemon-moves', null, { params: { forceRefresh } }),
  startPokemonMoveSyncJob: (mode = 'MISSING', pokemonPageUrls = {}) =>
    rosterClient.post('/sync-pokemon-moves/jobs', { mode, pokemonPageUrls }),
  getPokemonMoveSyncJob: (jobId) =>
    rosterClient.get(`/sync-pokemon-moves/jobs/${encodeURIComponent(jobId)}`),
  syncMovesFromPokemonPage: (apiName, url) =>
    rosterClient.post(`/pokemon/${encodeURIComponent(apiName)}/sync-moves-from-page`, null, { params: { url } }),
  translateMoveDescriptions: (forceRefresh = false) =>
    rosterClient.post('/translate-move-descriptions', null, { params: { forceRefresh } }),
  syncMoveNames: (forceRefresh = false) =>
    rosterClient.post('/sync-move-names', null, { params: { forceRefresh } }),
  syncItems: () => rosterClient.post('/sync-items'),
  // 官方名單 + PokeAPI + Showdown（kind: MOVES | ITEMS | LEARNSETS）
  startOfficialSyncJob: (kind, dryRun = true, prune = false) =>
    rosterClient.post('/official/jobs', null, { params: { kind, dryRun, prune } }),
  // 只同步單一寶可夢的可學招式（同步呼叫，單隻很快）
  syncPokemonLearnset: (apiName, dryRun = true, prune = false) =>
    rosterClient.post('/official/sync-learnsets', null, { params: { apiName, dryRun, prune } }),
  getOfficialSyncJob: (jobId) =>
    rosterClient.get(`/official/jobs/${encodeURIComponent(jobId)}`),
  syncItemChineseNames: (forceRefresh = false) =>
    rosterClient.post('/sync-item-chinese-names', null, { params: { forceRefresh } }),
  syncAbilities: (forceRefresh = false) =>
    rosterClient.post('/sync-abilities', null, { params: { forceRefresh } }),
  syncAbilityDetails: (forceRefresh = false) =>
    rosterClient.post('/sync-ability-details', null, { params: { forceRefresh } }),
  syncPokemonJapaneseNames: (forceRefresh = false) =>
    rosterClient.post('/sync-pokemon-japanese-names', null, { params: { forceRefresh } }),
}
