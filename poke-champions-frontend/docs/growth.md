# Phase 8 全站成長報表

首份本機報表（截至 2026-12-26）在 12 月 29 日以 Windsor 唯讀查詢 [GA4](https://analytics.google.com/analytics/web/#/p532572174/reports/intelligenthome) 和 [Search Console](https://search.google.com/search-console?resource_id=sc-domain%3Avictorpoke-champions.com)。GA4 資源為 `532572174`，搜尋資源為 `sc-domain:victorpoke-champions.com`。兩來源依各自報表的日曆日期計算。截止日取兩邊資料都可用的日期，Search Console 不開啟未定案資料。

## 重跑報表

在前端目錄產生查詢規格。指令只讀本機檔案，沒有外部請求、憑證或排程。

```sh
npm run --silent report:growth -- --day0 2026-12-13 --through 2026-12-26 --checkpoint 7 > /tmp/growth.json
```

1. `day0` 是 Phase 4 與 8A 都通過正式驗收的日期。第 7 天比較前後各 7 天。第 28、30、60、90 天都用當日結束的 28 天，對照驗收前固定 28 天，排除第 0 天。另列截至 `through` 的最近 28 天。未滿檢查期會停止。Phase 9 兩個入口維持[各自的開放日與分組](builder-impact.md)。
2. 對 `reports` 的每一項，把 `request` 交給 Windsor 的 `get_data`。先核對帳號及可用欄位，成功後將回傳的 `data` 陣列放進同一項的 `data`，保留原查詢規格。相同查詢可共用結果。Search Console 以日期查詢，可從同一來源、相同篩選的較長資料逐日切出所需區間。GA4 要按整段時間查詢，逐日相加會重複計入使用者。
3. 如果查詢尚未完成、權限或歷史區間不足，請保留 `null` 並在進度紀錄標明限制。不要用零補齊，或拿不同天數的數字直接比較。只保存彙總，不保存使用者識別碼、隊伍內容、查詢文字或完整網址。
4. 產出 Markdown。讀取時核對查詢的帳號、日期、欄位及篩選。重複彙總、日期越界、非法計數、空白範本會報錯。搜尋缺日時只列有資料的日數。

```sh
npm run --silent report:growth -- --input /tmp/growth.json > /tmp/growth.md
```

## 指標與限制

- 日本按 `country=Japan`。介面語言按事件範圍的 `site_locale`。同一人可能切換語言，也可能同時出現在新訪和回訪組。固定報表分別取各組與全站，分組不相加。
- 自然搜尋按 GA4 工作階段預設管道群組 `Organic Search`。日本自然搜尋另加國家篩選。互動率為互動工作階段除以工作階段。新訪與回訪按 GA4 的 `new_vs_returning`，未分類工作階段仍在總數中。
- Search Console 以國家篩選搭配日期合計。CTR 為總點擊除以總曝光。按頁面拆分僅供診斷，不能加總取代網站層級數字。GA4 的工作階段與搜尋點擊也不可互換。
- 十個核心事件採各自的事件次數。舊版 `page_view` 缺語言標記，介面分析僅能看有帶語言的事件樣本。正式部署後確認各語言的瀏覽事件有資料，再比較同口徑的完整期間。驗收前核心事件尚在部署，無法作為完整基準。
- 本次 Windsor 能取得的歷史區間為最近 30 日，未取得 2026-11-15 至 12-12 的完整基準。第 28 天以後若仍無同期間的可信封存或原始報表，就只列檢查期，保留基準和差異空白。

## 搜尋漏斗及七日回訪

[全站查詢](../scripts/growth-funnel.sql)採 [GA4 每日匯出欄位](https://support.google.com/analytics/answer/7029846?hl=en)。將 `PROJECT.analytics_PROPERTY` 換成已核對的資料集，指定 DATE 參數 `start_date`、`end_date`、`through_date`。前兩項限定受觀察期間，最後一項是已穩定的最後日表。分開執行比較期，檢查費用、資料涵蓋與事件啟用日。若要避免跨上線日影響，基準期的最後可追蹤日設為驗收前一天。

- 只用已同意、有匿名使用者和工作階段編號且未標為除錯的事件。各階段依時間與批次順序嚴格遞增，重試可以補齊，不跨工作階段。依序為站內搜尋、詳情、傷害或速度工具、空隊加入第一隻、儲存或分享。每步除以上一步的工作階段數。只有進階篩選不算文字搜尋。建隊完成與有效選出另依 8B-1、8B-2 計算。
- 分組固定於各次首次搜尋。全站、日本地區、日文介面、自然媒介及日本自然媒介分列。匯出以 `cross_channel_campaign.medium=organic` 分組，與 GA4 報表的預設管道群組可能有差異。
- 每組每人取期間首次搜尋，之後第 1～7 個日曆日另開工作階段並有查詢中任一項操作才算回訪。追蹤日表齊全的 `eligible_users` 作分母。分母為零時回訪人數與比率留空。檢查期間缺日會停止，日表存在仍須核對事件是否正常收集。只輸出彙總，匿名識別可能因跨裝置或清除 Cookie 而重算。
- 正式站尚未找到可用的每日匯出。取得前，不能用總事件數或 GA4 returning 人數估算此漏斗及回訪率。此口徑也與 8B-2 首次有效選出後的推演或實戰回訪分開。
