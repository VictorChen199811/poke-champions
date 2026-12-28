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

### 持有物的日文名稱（2026-12 起）

`sync-item-chinese-names` 的日文名稱來自 PokeAPI：新的 Mega 進化石 PokeAPI 沒有資料（日文名稱會是空的，日文頁面退回顯示中文），另有幾顆和官方名稱不同（官方會省略寶可夢名稱結尾的長音或「ン」，例如 ピクシナイト、カイリュナイト）。

- 執行第 5 步之後，接著套用 `scripts/patch-held-item-japanese-names-2026-12-13.sql`。這支 patch 可重複執行，只更新列出的道具。
- `sync-item-chinese-names?forceRefresh=true` 會把修正過的名稱蓋回 PokeAPI 的版本，之後要再套用一次。
- 2026-12-13 已套用到正式環境一次（套用方式與前後比對結果寫在 SQL 檔開頭）。可以不經資料庫密碼套用：把檔案放到 GCS，用 `gcloud sql import sql <執行個體> gs://…/patch.sql --database=postgres --user=postgres`，前後各用 `gcloud sql export csv … --query=…` 匯出 `held_items` 比對。套用前先 `gcloud sql backups create`。
- patch 最後的查詢應該回傳 0 筆（沒有任何道具缺日文名稱）。有新道具時，以官方的使用可能道具名單（日文版與英文版逐項對照）補進 patch。
- 前端 `poke-champions-frontend/src/data/itemNameOverrides.js` 有同一份名稱，作為後端資料修正前的後備；後端修正並確認後可以刪掉對應項目。

### 修正已匯入的賽事隊伍

賽事隊伍匯入時，`held_items` 或特性表缺的資料不會自己補回。log 出現「held_items 沒有道具」時，先跑第 5、6 步補齊，再到後台「排程」頁的「修正已匯入的賽事隊伍」，先試算、備份資料庫，再寫入。也可以直接呼叫 API：

1. `POST /api/admin/tournament-teams/refresh?page=0`：預設 `dryRun=true`，只回報會變動的隊伍數。
2. 確認數字合理後，備份資料庫，加上 `dryRun=false` 寫入。
3. `page` 從 0 逐頁執行到 `totalPages - 1`。預設每頁 30 場，逾時就調低 `maxTournaments`。

這支 API 會重新向 Limitless 抓隊伍，只更新自動匯入的隊伍，分享碼、標題與瀏覽數不變。重建後成員或道具變少的隊伍會保留原資料，並計入 `teamsKept`。

大會詳情頁與環境統計讀的是 `limitless_standing`，不在這支 API 的範圍；要一併修正，用 `POST /api/meta/vgc/run-full?forceResync=true`。

## 驗收

- 當季 `season_pokemon` 與官方名冊數量相符，且 Mega 數量正確。
- `stats_synced=false` 的寶可夢數量為 0。
- `moves` 與 `pokemon_moves` 筆數符合本機驗證結果；檢查特殊形態（Floette Eternal、Palafin Hero）。
- Limitless 同步回傳 `errors=0`，並產生對應 format 的 VGC snapshot 與趨勢 digest。
