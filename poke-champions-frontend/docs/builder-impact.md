# Phase 8B-2 組隊回訪與成效報表

範例隊伍與自動組隊各用自己的實際開放日。先按[事件驗收與 8B-1 基準](analytics-events.md#8b-1-正式基準與取數)確認舊流程，再記下各入口的開放範圍、時區與日期。兩入口開放時間不同時，第二份報表的基準可能已含第一個入口。

## 產生報表

在前端目錄執行以下指令。**專案、日期與賽季都是示例**，需換成驗證過的資料。指令只將 GoogleSQL 寫到標準輸出，不連線或執行查詢。

```sh
npm run --silent report:builder -- --dataset example-project.analytics_123 \
  --entry starter --launch 2027-01-01 --history 2026-11-01 \
  --through 2027-01-07 --checkpoint 7 > starter-day7.sql

npm run --silent report:builder -- --dataset example-project.analytics_123 \
  --entry generated --launch 2027-01-10 --history 2026-11-01 \
  --through 2027-02-06 --checkpoint 28 \
  --seasons M9=2026-11-01,M10=2027-01-06 > generated-day28.sql
```

1. `--dataset` 填 BigQuery 的專案與 GA4 每日匯出資料集。`--entry` 選 `starter` 或 `generated`。每個入口要分別跑 `--checkpoint 7` 和 `28`。
2. 日期依 GA4 資源時區。`--launch` 當天算第 1 天，若當天只開放部分時間請註記。基準是前 28 個日曆日。`--history` 用最早可確認事件和匯出可靠的日期，兩次報表固定相同起點。「首次」限這段可觀察歷史，缺少較早紀錄會高估首次人數。
3. `--through` 用最新已穩定的完整日表日期，查詢最多取到第 7 或 28 天。提早跑會標為預查。重跑時留意遲到事件。`--seasons` 選填，每個起日生效至下一起日，必須涵蓋已知的所有換季日，無法確認時省略，列為 `unknown`。
4. 對照 [GA4 每日匯出欄位](https://support.google.com/analytics/answer/7029846?hl=en)，確認日表含 `is_active_user`、批次順序、`geo.country` 及 `session_traffic_source_last_click.cross_channel_campaign` 的來源與媒介。確認查詢位置、讀取權限和掃描量後，在 BigQuery 一次執行整份腳本。它讀取每日表和表目錄，建立暫存表，最後只輸出彙總。若缺匯出或必要欄位，登記資料不足。
5. 回填 [PLAN.md](../../PLAN.md#8b-2-回訪與成效報表) 的日期、樣本、比率、限制與決策。先看 `dimension=all`，再分別看日本地區與日文介面。日文限定試行時，其他語言的結果只能作背景參考。

## 檢查資料品質

- `rollout`、`launch_date`、`checkpoint_day`、`history_start` 記錄入口和時程。`before_start/end/days`、`after_start/end/days` 分列實際可讀日表的首尾日期及天數。檢查 `incomplete_window`、`spans_seasons`、`unknown_season_days`。日表存在仍需核對當天有正常收集事件。
- `excluded_early_sessions` 是基準期提早接觸該入口而排除的工作階段。非零時先核對開關和日期。`other_entry_sessions` 列出接觸另一入口的工作階段，保留在整體指標內。開放日期前後切開計算，跨界的同次轉換可能低估。
- 每列依 `dimension`、`bucket`、`metric` 分組。`before_n / before_total` 與 `after_n / after_total` 是兩期分子與分母，`*_rate` 介於 0 和 1，`delta_pp` 為後期減前期的百分點。單純計數只有 `*_n`。缺分母時比率留空。新入口在基準期通常沒有取得方案者，採用率無法作前後差值。
- 任一期比率分母不足 `--minimum`（預設 30，列於 `minimum_base`）或缺少其中一期時，`low_base=1`。這是人工複查提示，無統計顯著性含義。比較時列實際兩期樣本數，期間不等時避免比較總次數。
- 僅計同意分析、有匿名使用者與工作階段編號、未標為除錯的事件。使用者依 `user_pseudo_id` 去重，跨裝置或清除 Cookie 可能重算。工作階段再加 `ga_session_id`。依事件時間與批次順序判斷先後，無法區分先後時不計後續轉換。不同分組可能重複包含同一人，不能直接相加。

## 第 7 天查錯誤與流失

| 指標 | 判讀 |
| --- | --- |
| `active_users`、`sessions` | 活躍標記為真的去重人數、可辨識的工作階段數 |
| `search_sessions` → `search_detail` → `detail_tool` → `tool_builder` → `builder_save_or_share` | 同次依序站內搜尋、詳情、傷害或速度工具、進入建構器、儲存或分享。第一步分母是所有工作階段，其後各除以上一步。另看不限路徑的 `builder_sessions` |
| `builder_incomplete`、`preview_only`、`import_without_advice` | 分別為空隊或部分隊伍未完成、空隊只看預覽未套用也未完成、匯入完成未再看同隊選出。分母依序是可建隊、空隊、匯入完成的工作階段 |
| `attempts`、`starts_without_offer` | 入口啟動次數、啟動過但全程無可用方案的工作階段占比。可能包含主動離開 |
| `failures` | 問題事件總數，另列載入 `load_failures`、複驗 `recheck_failures` 及寫入或復原 `write_failures` |
| `results` | 自動組隊搜尋結束筆數。以此為分母觀察 `no_solution`、`missing_data`、`cancelled`、`invalid_runs`、`partial_runs` 及耗時小於 1 秒、1 至未滿 3 秒、3 至 5 秒、超過 5 秒 |

## 第 28 天比較體驗與回訪

| 指標 | 判讀 |
| --- | --- |
| `empty_experience`、`empty_manual` | 空隊進入人數作分母。前者須同次完成合法六人後查看同隊同賽制的有效選出，後者計手動完成者 |
| `partial_completion` | 首次進入時已有 1～5 隻，同次完成合法六人的工作階段占比。滿隊另看 `cohort=full` |
| `adopted`、`opening_viewed` | 分入口取每人首次可用範例預覽或自動組隊有 1～3 案的成功／部分結果。只看同次後續行為，分列最後一次套用後未再復原、實際顯示開局的人數占比 |
| `undone` | 同次套用者中至少復原過一次的比例。復原再套用者同時計入採用及復原 |
| `first_advice`、`pending_followup` | 首次有效選出人數（含預覽、已套用及其他有效結果）、未能完整觀察其後七天的人數 |
| `return_any`、`return_simulation`、`return_battle` | 首次有效選出當日為第 0 天。只納入同一比較期內第 1～7 天日表全數具備者，計算不同工作階段回來推演或結算實戰的人數占比。兩項分列，合計按人去重 |

第 7 天尚無滿七天的上線後樣本，第 28 天最多可追蹤前 21 天首次查看者。回訪涵蓋所有有效選出使用者，按首次查看的工作階段歸組。回訪與整體建隊成效可能同時受另一入口、流量及賽季影響，不能據此推論推薦提升勝率。

分組各自獨立。`region=Japan` 與 `locale=ja` 分開看，語言優先用首次進入建構器時的介面，其次用同次首次有記錄的語言。`audience` 以工作階段序號區分新舊，`channel=organic` 看自然搜尋，`traffic_source` 看固定來源代碼。`season` 按進入建構器或首次造訪日期。`format` 優先用首次可用方案賽制，其次用進入建構器或首次有效選出的賽制。`cohort` 是首次隊伍狀態。`method` 只在完成後才有建隊方式，適合看完成者組成，不能用來推算各方式的起始轉換率。
