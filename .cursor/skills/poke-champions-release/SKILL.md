---
name: poke-champions-release
description: >-
  Deploys Poké Champions to production (Cloud Run API + Firebase Hosting) and
  updates user-facing release notes in i18n. Use when the user asks to ship a
  release, deploy to production, go live, publish Firebase, push Docker to GCP,
  or update the changelog / version bell / 更新紀錄 for zh-TW, en, ja.
---

# Poké Champions：上線部署與使用者更新紀錄

## 觸發時機

使用者要「部署上線」「發版」「Firebase 部署」「Cloud Run 更新」「寫更新紀錄／版本號／小紅點」時套用本流程。

## 總流程（建議順序）

1. **確認變更範圍**：僅前端、僅後端、或兩者皆需。
2. **更新使用者可見的更新紀錄**（若本次有前端使用者可見變更，預設要更新）：見下方「更新紀錄」。
3. **推送 Git（建議）**：先 commit 並 push，確保部署對應到可追蹤版本。見下方「Git 推送章節」。
4. **後端**（若需）：Docker 建置並推送映像，更新 Cloud Run。
5. **前端**：`npm run build` 後 `firebase deploy --only hosting`。
6. **若第 2 步有調整 i18n 更新紀錄，必須再執行一次第 5 步**，確保 changelog 已進入最新部署版本。

Secrets／專案 ID 由操作者本機環境與 GCP 控制台提供；代理不應在回覆中捏造憑證。

---

## Git 推送章節（部署前）

部署前建議先把本次變更推上遠端，讓「線上版本」和「Git 版本」一致，方便回溯。

### 建議流程

```bash
git status
git add -A
git commit -m "你的版本訊息"
git push
```

### 規則

| 項目 | 說明 |
|------|------|
| 先 commit 再 deploy | 避免已上線但 Git 尚未記錄，導致無法快速對照 |
| commit 內容 | 應包含：功能修正、i18n changelog、部署前必要調整 |
| push 目標 | 依團隊流程推到當前工作分支（或 release 分支） |
| 安全性 | 不要把 `.env`、金鑰、憑證檔提交到 Git |

> 若使用者明確要求「先部署不 push」，可跳過此章節，但要在回覆中說明風險。

---

## 更新紀錄（使用者版本與小紅點）

- **元件**：`poke-champions-frontend/src/components/ChangelogBell.vue`  
  - 已讀狀態鍵：`pokeChangelogLastSeenVersion`（與陣列**第一筆**的 `version` 比對）。
- **資料來源**：`tm('changelog.versions')`，陣列**索引 0 = 最新**，會顯示「最新」與小紅點邏輯。

### 必須修改的檔案（三語同步）

在以下檔案的 `changelog.versions` 陣列**最前面**新增一筆（與現有結構一致）：

- `poke-champions-frontend/src/i18n/locales/zh-TW.json`
- `poke-champions-frontend/src/i18n/locales/en.json`
- `poke-champions-frontend/src/i18n/locales/ja.json`

### 單筆結構

```json
{
  "version": "v1.6.3",
  "headline": "一句話摘要（各語系自行翻譯語氣，勿硬翻）",
  "date": "2026-04-18",
  "items": ["具體條列一", "具體條列二"]
}
```

### 規則

| 項目 | 說明 |
|------|------|
| 版本號 | 新功能 → minor +1（v1.5.0 → v1.6.0）；修復／小改 → patch +1（→ v1.5.1） |
| `version` | 不可與歷史重複；三語 **同一字串** |
| `date` | 三語 **同一日期**（發布日或公告日） |
| `items` | 各語系翻譯；用完整句子、使用者能理解的說明 |
| 文字 | 須走 i18n，**不要**在元件內硬編碼這些字串 |
| **admin 功能** | 位於 `src/views/admin/` 下的頁面、或後端僅供管理員使用的 API／功能，**不列入** changelog `items`；若本次只有 admin 變更，可跳過整筆更新紀錄 |

---

## 後端部署（Cloud Run）

### 環境變數（GCP 控制台／服務設定）

| 變數 | 說明 |
|------|------|
| `SPRING_PROFILES_ACTIVE` | `gcp` |
| `GCP_SQL_INSTANCE_CONNECTION_NAME` | `PROJECT:REGION:INSTANCE` |
| `GCP_SQL_DATABASE` | 例如 `poke-champions-db` |
| `GCP_SQL_USER` / `GCP_SQL_PASSWORD` | Cloud SQL；密碼建議 Secret Manager |
| `APP_CORS_EXTRA_ORIGINS` | 自訂網域，逗號分隔 |

### 建置與推送（Apple Silicon 必加平台）

```bash
export PROJECT_ID=你的GCP專案ID
export REGION=asia-east1

cd poke-champions-backend
docker build --platform linux/amd64 \
  -t "${REGION}-docker.pkg.dev/${PROJECT_ID}/poke-repo/poke-api:latest" .
docker push "${REGION}-docker.pkg.dev/${PROJECT_ID}/poke-repo/poke-api:latest"
```

接著在 GCP 讓 Cloud Run 服務使用新映像（專案慣用流程／控制台或 gcloud）。

### 常見問題（精簡）

| 症狀 | 處理 |
|------|------|
| `manifest must support amd64/linux` | 建置加 `--platform linux/amd64` |
| 容器無法監聽 PORT | 確認 `server.port=${PORT:8080}`、`server.address=0.0.0.0` |
| Cloud SQL 連不上 | 檢查 `GCP_SQL_INSTANCE_CONNECTION_NAME`、服務帳號 `roles/cloudsql.client` |
| OOM | Cloud Run 記憶體至少 **512 MiB** |

更細說明見倉庫規則 `.cursor/rules/release-workflow.mdc`。

---

## 前端部署（Firebase Hosting）

```bash
cd poke-champions-frontend
cp .env.production.example .env.production
# 設定 VITE_API_BASE_URL=https://你的Cloud-Run-URL 等
npm run build
firebase deploy --only hosting
```

---

## 代理執行檢查清單

- [ ] 若本次有前端使用者可見變更：三語 `changelog.versions` 已新增且 `version`／`date` 一致  
- [ ] 後端：映像為 `linux/amd64`，推送到 Artifact Registry  
- [ ] 前端：`.env.production` 指向正式 API，`build` 成功後再 `firebase deploy`  
- [ ] 若 changelog 本回合有異動：已重新 `npm run build` 並再次 `firebase deploy --only hosting`  
- [ ] 未在對話中洩漏密碼、Token、連線字串  

若使用者只要求「寫 changelog」而未要求部署，僅完成 i18n 三檔即可。
