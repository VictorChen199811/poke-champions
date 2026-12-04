# Cloud SQL 磁碟縮減搬遷手冊（100 GB → 10 GB）

> 目的：把 `poke-champions-project`（100 GB SSD，實際只用約 0.3 GB）搬到新的 10 GB 執行個體，
> 每月約省 US$15（約 450–500 TWD），同時把自動備份打開。
> Cloud SQL 的磁碟**只能加大、不能縮小**，所以做法是「開新執行個體 → 匯出 → 匯入 → 切換 Cloud Run」。

## 現況（2026-12-04 查詢）

| 項目 | 值 |
|---|---|
| 舊執行個體 | `poke-champions:asia-east1:poke-champions-project` |
| 版本 / 方案 | POSTGRES_18、ENTERPRISE、`db-f1-micro`、ZONAL |
| 磁碟 | 100 GB SSD，自動擴充關閉，實際用量約 300 MB |
| 自動備份 | **關閉**（只有幾份手動備份） |
| 資料庫 / 使用者 | 只有 `postgres` 資料庫；使用者 `postgres`（BUILT_IN） |
| Flags | `cloudsql.iam_authentication=on` |
| 使用者 | Cloud Run `poke-api`（env `GCP_SQL_INSTANCE_CONNECTION_NAME` + Cloud SQL 掛載） |
| 寫入來源 | Cloud Scheduler `poke-api-limitless-daily`（每天 03:00 台北）、後台手動同步 |
| 寫死舊名稱的地方 | `poke-champions-backend/scripts/sync-tournament-data-from-prod.sh` 第 16 行 |

## 停機與風險

- **API 不會中斷**：Cloud Run 換 revision 是無縫切換。
- **資料凍結時間約 10–20 分鐘**：從最後一次匯出到切換完成這段期間，寫進舊庫的資料不會跟過去。
  所以要先暫停 Scheduler，且這段時間不要在後台做同步。
  另外，前台使用者也會寫入資料（`app_user` 註冊、`shared_team` 分享隊伍），凍結期間這兩類的新資料也會遺失，所以要挑流量低的時段。
- **回滾**：把 Cloud Run 的連線改回舊執行個體即可（切換後寫進新庫的資料不會回到舊庫）。
- 建議在低流量時段執行（例如平日上午），並且避開 03:00 的排程。

---

## 0. 共用變數

```bash
export PROJECT_ID=poke-champions
export REGION=asia-east1
export OLD=poke-champions-project
export NEW=poke-champions-pg
export BUCKET=gs://poke-champions-sql-migration-20261204   # 若名稱被占用就換一個
gcloud config set project "$PROJECT_ID"
```

## 1. 事前準備（可提前一天做，不影響線上）

### 1-1 舊庫先做一份手動備份

```bash
gcloud sql backups create --instance="$OLD" --description="pre-disk-migration"
```

### 1-2 建立新執行個體（約 10 分鐘）

```bash
gcloud beta sql instances create "$NEW" \
  --database-version=POSTGRES_18 \
  --edition=ENTERPRISE \
  --tier=db-f1-micro \
  --region="$REGION" \
  --availability-type=zonal \
  --storage-type=SSD \
  --storage-size=10 \
  --storage-auto-increase \
  --storage-auto-increase-limit=20 \
  --backup-start-time=18:00 \
  --retained-backups-count=7 \
  --database-flags=cloudsql.iam_authentication=on \
  --maintenance-window-day=SUN \
  --maintenance-window-hour=0 \
  --deletion-protection
```

- `--backup-start-time=18:00` 是 UTC，也就是台北 02:00，避開 03:00 的排程。
- 自動擴充上限設 20 GB，避免磁碟意外滿了而停機，同時不會無限長大（`--storage-auto-increase-limit` 只有 `gcloud beta` 支援）。
- 7 份自動備份，以 0.3 GB 的資料量來說每月只要幾塊台幣。

### 1-3 設定 `postgres` 密碼

密碼**必須跟 Cloud Run 的 `GCP_SQL_PASSWORD` 完全一樣**，否則新 revision 會因為 `password authentication failed` 而無法啟動（2026-12-04 第一次切換就是因為這樣失敗）。
`GCP_SQL_PASSWORD` 是一般環境變數，可以直接從服務設定讀出來套用，不要用手打：

```bash
gcloud sql users set-password postgres --instance="$NEW" --password="$(gcloud run services describe poke-api --region="$REGION" --format=json | python3 -c "import json,sys;print(next(e['value'] for e in json.load(sys.stdin)['spec']['template']['spec']['containers'][0]['env'] if e['name']=='GCP_SQL_PASSWORD'),end='')")"
```

### 1-4 建立中轉用的 GCS bucket，並授權給兩個執行個體

```bash
gcloud storage buckets create "$BUCKET" --location="$REGION" --uniform-bucket-level-access

OLD_SA=$(gcloud sql instances describe "$OLD" --format='value(serviceAccountEmailAddress)')
NEW_SA=$(gcloud sql instances describe "$NEW" --format='value(serviceAccountEmailAddress)')

gcloud storage buckets add-iam-policy-binding "$BUCKET" \
  --member="serviceAccount:$OLD_SA" --role=roles/storage.objectAdmin
gcloud storage buckets add-iam-policy-binding "$BUCKET" \
  --member="serviceAccount:$NEW_SA" --role=roles/storage.objectViewer
```

## 2. 預演（不影響線上，建議一定要做）

把資料匯入新庫的另一個資料庫 `rehearsal`，確認匯出和匯入都能成功、筆數對得上。

```bash
gcloud sql export sql "$OLD" "$BUCKET/rehearsal.sql.gz" --database=postgres

gcloud sql databases create rehearsal --instance="$NEW"
gcloud sql import sql "$NEW" "$BUCKET/rehearsal.sql.gz" --database=rehearsal --user=postgres --quiet
```

比對每張表的精確筆數和每個 sequence 的目前值。這裡用 Cloud SQL 在伺服器端把查詢結果匯出成 CSV，**不需要資料庫密碼，本機也不用裝 psql**。
新庫要寫入 bucket，所以需要先多給它 `objectCreator` 權限（只要給一次）：

```bash
NEW_SA=$(gcloud sql instances describe "$NEW" --format='value(serviceAccountEmailAddress)')
gcloud storage buckets add-iam-policy-binding "$BUCKET" \
  --member="serviceAccount:$NEW_SA" --role=roles/storage.objectCreator

Q="SELECT 'table' AS kind, table_name AS name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text AS v FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' UNION ALL SELECT 'seq', sequencename, coalesce(last_value::text,'null') FROM pg_sequences WHERE schemaname='public' ORDER BY 1,2"

# 第 3-3 步要比對新庫時，把 --database=rehearsal 改成 --database=postgres
gcloud sql export csv "$OLD" "$BUCKET/counts-old.csv" --database=postgres  --query="$Q" --quiet
gcloud sql export csv "$NEW" "$BUCKET/counts-new.csv" --database=rehearsal --query="$Q" --quiet

gcloud storage cp "$BUCKET/counts-old.csv" "$BUCKET/counts-new.csv" .
diff counts-old.csv counts-new.csv && echo IDENTICAL
```

> 2026-12-04 預演結果：27 張表、27 個 sequence 完全一致（diff 沒有輸出），dump 檔約 13 MB，匯出和匯入各約 1 分鐘。

確認沒問題後刪掉預演資料庫：

```bash
gcloud sql databases delete rehearsal --instance="$NEW" --quiet
```

> 匯入時如果出現權限或 owner 相關的錯誤，先停下來，不要進行正式切換。

## 3. 正式切換（約 20–30 分鐘）

### 3-1 凍結寫入

```bash
gcloud scheduler jobs pause poke-api-limitless-daily --location="$REGION"
```

這段期間不要使用後台的任何同步功能。

### 3-2 最終匯出 → 匯入

```bash
gcloud sql export sql "$OLD" "$BUCKET/final.sql.gz" --database=postgres
gcloud sql import sql "$NEW" "$BUCKET/final.sql.gz" --database=postgres --user=postgres --quiet
```

### 3-3 比對筆數

用第 2 步的 CSV 比對方式，把新庫的 `--database=rehearsal` 改成 `--database=postgres`，`diff` 必須沒有任何輸出。

### 3-4 把 Cloud Run 切到新庫

```bash
gcloud run services update poke-api --region="$REGION" \
  --set-cloudsql-instances="$PROJECT_ID:$REGION:$NEW" \
  --update-env-vars="GCP_SQL_INSTANCE_CONNECTION_NAME=$PROJECT_ID:$REGION:$NEW"
```

`--update-env-vars` 只改這一個變數，其他的環境變數和 Secret 都不受影響。
新 revision 如果啟動失敗，Cloud Run 會讓流量繼續留在舊 revision，網站不會中斷。不過服務設定已經記下新值，修正問題後再跑一次時，要多加一個 `--update-labels=db-migration=<日期>`，才會產生新的 revision。

### 3-5 驗證

```bash
# 新 revision 是否已接 100% 流量、有沒有連線錯誤
gcloud run services describe poke-api --region="$REGION" --format="value(status.traffic)"
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="poke-api" AND severity>=ERROR' \
  --freshness=15m --limit=20
```

- 打開前端，點幾個會讀取資料庫的頁面（寶可夢列表、Meta trends、隊伍等）。
- 後台登入後看一下資料是否正常。

### 3-6 恢復排程，並手動跑一次確認寫入正常

```bash
gcloud scheduler jobs resume poke-api-limitless-daily --location="$REGION"
gcloud scheduler jobs run poke-api-limitless-daily --location="$REGION"
```

跑完到 Cloud Run 日誌確認同步成功。

### 3-7 更新 repo 裡寫死的舊名稱

`poke-champions-backend/scripts/sync-tournament-data-from-prod.sh` 第 16 行：

```bash
INSTANCE="poke-champions:asia-east1:poke-champions-pg"
```

## 4. 回滾（若 3-5 或 3-6 有問題）

```bash
gcloud run services update poke-api --region="$REGION" \
  --set-cloudsql-instances="$PROJECT_ID:$REGION:$OLD" \
  --update-env-vars="GCP_SQL_INSTANCE_CONNECTION_NAME=$PROJECT_ID:$REGION:$OLD"
gcloud scheduler jobs resume poke-api-limitless-daily --location="$REGION"
```

## 5. 收尾（觀察 3–7 天沒問題後）

舊執行個體只要還存在，就會繼續收 100 GB 磁碟的錢，所以觀察期不要拖太久。

```bash
# 刪除前再確認一次新庫的自動備份有在跑
gcloud sql backups list --instance="$NEW" --limit=3

# 刪除舊執行個體（它的所有備份會一起刪掉，GCS 裡的 final.sql.gz 就是最後的存檔）
gcloud sql instances delete "$OLD"
```

`final.sql.gz` 建議保留在 bucket 裡當最後的存檔（0.3 GB 每月不到 1 TWD）。其他檔案可以刪除：

```bash
gcloud storage rm "$BUCKET/rehearsal.sql.gz"
```

## 檢查清單

- [x] 1-1 舊庫手動備份（2026-12-04）
- [x] 1-2 新執行個體建立完成（2026-12-04）
- [x] 1-3 `postgres` 密碼設成與 Cloud Run 相同（2026-12-04）
- [x] 1-4 bucket 與權限（2026-12-04）
- [x] 2 預演匯入成功，筆數一致（2026-12-04）
- [x] 3-1 暫停 Scheduler（2026-12-04）
- [x] 3-2 最終匯出與匯入（2026-12-04）
- [x] 3-3 筆數一致（2026-12-04）
- [x] 3-4 Cloud Run 切換（2026-12-04）
- [x] 3-5 頁面與日誌驗證（2026-12-04）
- [x] 3-6 恢復 Scheduler 並手動跑一次（2026-12-04）
- [x] 3-7 更新同步腳本（2026-12-04）
- [ ] 5 觀察期結束，刪除舊執行個體
