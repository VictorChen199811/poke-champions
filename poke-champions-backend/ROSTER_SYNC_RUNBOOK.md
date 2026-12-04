# 賽制名冊同步 Runbook

每次官方賽制異動前，先確認官方公告的 `pageId`、Eligible Pokémon event URL 與新增 Mega 名稱映射。

## 執行前

1. 建立 Cloud SQL backup 並記錄 `pokemon`、`season_pokemon`、`moves`、`pokemon_moves` 的筆數。
2. 確認 `scraper.page-id`、`scraper.eligible-url` 與 `limitless.active-vgc-format` 已對應新賽制。
3. 在本機先執行完整流程並驗收；長時間的 `sync-pokemon-moves` 需要 Cloud Run 至少 1 GiB 記憶體。

## 驗證方式（2026-12 起）

名冊與資料同步類的寫入 API（`/api/roster/**` 的非 GET 請求，以及 `/api/meta/vgc/sync-tournaments`、`/aggregate`、`/run-full`、`/api/meta/ranked/sync`、`/api/meta/trends/refresh`、`/api/news/official/sync`）除了 `X-Api-Key`，還必須帶管理員 token（見 `AdminWriteGuardFilter`）。`X-Api-Key` 會打包進前端，不能當成寫入權限。

```bash
TOKEN=$(curl -s -X POST "$API/api/admin/login" -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"username":"<ADMIN_USER>","password":"<ADMIN_PASSWORD>"}' | jq -r .token)
curl -X POST "$API/api/roster/sync-types" -H "X-Api-Key: $KEY" -H "Authorization: Bearer $TOKEN"
```

token 24 小時內有效。Cloud Scheduler 走 `/api/internal/scheduler/**`，有自己的 token，不受影響。

## 同步順序

1. `POST /api/roster/full-sync?pageId=<PAGE_ID>`
2. `POST /api/roster/sync-types`
3. `POST /api/roster/sync-moves`
4. `POST /api/roster/sync-pokemon-moves?forceRefresh=true`
5. `POST /api/roster/sync-items`、`POST /api/roster/sync-item-chinese-names`
6. `POST /api/roster/sync-abilities?forceRefresh=true`、`POST /api/roster/sync-ability-details`
7. `POST /api/roster/sync-pokemon-japanese-names`
8. `POST /api/admin/schedule/run`、`POST /api/meta/trends/refresh?format=<FORMAT>`

若 Cloud Run 被 Game8 阻擋或長時間同步失敗，使用本機已驗收資料產生以 `ON CONFLICT` 保護的增量 SQL patch，透過 Cloud SQL Auth Proxy 匯入正式環境。

## 驗收

- 當季 `season_pokemon` 與官方名冊數量相符，且 Mega 數量正確。
- `stats_synced=false` 的寶可夢數量為 0。
- `moves` 與 `pokemon_moves` 筆數符合本機驗證結果；檢查特殊形態（Floette Eternal、Palafin Hero）。
- Limitless 同步回傳 `errors=0`，並產生對應 format 的 VGC snapshot 與趨勢 digest。
