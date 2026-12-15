# 每週配招變化資訊圖

比較兩個 Battle Data 排位快照（預設：最新 vs 7 天前），輸出中文／日文 PNG（寬 1080，高度依內容）。

## 資料

後端 `GET /api/meta/ranked/changes`（需公開 X-Api-Key）：

| 參數 | 預設 | 說明 |
|---|---|---|
| battleMode | double | double / single |
| days | 7 | 往回幾天找基準快照（1–13；快照只保留 14 天） |
| top | 30 | 只看排位前 N 名 |
| threshold | 5 | 只列出變動 ≥ N 個百分點的項目 |
| limit | 6 | 上升／下降各列幾筆 |

基準快照 = 最新快照時間往回 `days` 天（容許 +12 小時）以前最新的一筆。
只出現在其中一週的招式／道具視為 0%（圖上顯示「榜外」）。

## 產生圖片

```bash
# 從 API
POKE_API_KEY=... NODE_PATH=$(npm root -g) node scripts/weekly-changes/render.mjs \
  --api "https://<backend>/api/meta/ranked/changes?battleMode=double" --out out/

# 從 JSON 檔（範例資料）
NODE_PATH=$(npm root -g) node scripts/weekly-changes/render.mjs \
  --input scripts/weekly-changes/sample-changes.json --out out/ --lang zh,ja
```

需要 Playwright 與 Noto Sans CJK 字型。寶可夢圖優先用站上的圖鑑圖，抓不到時改用 PokeAPI official artwork（地區形態可能顯示成原始形態）。

資料出處依 Battle Data API 規則標示在頁尾。
