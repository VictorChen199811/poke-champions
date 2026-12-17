# GA4 核心功能事件（Phase 8A）

GA4 資源：`G-MN3EEBL4Y1`（`index.html`）。所有核心事件都經過 `src/utils/analytics.js` 的 `trackEvent(name, params)` 送出；新增或修改事件時，同時更新該檔的 `EVENT_PARAMS` 與本文件。

## 共通規則

| 規則 | 作法 |
| --- | --- |
| 同意狀態 | `localStorage['poke-consent'] === 'granted'` 才送。未選擇或拒絕時 `trackEvent` 直接返回，不呼叫 `gtag`。 |
| 參數白名單 | 只送 `EVENT_PARAMS` 列出的事件與參數，其餘丟棄。 |
| 不送自由輸入 | 字串值必須是代碼格式（`/^[A-Za-z0-9][A-Za-z0-9_.,-]{0,99}$/`：apiName、slug、列舉值）。搜尋字串、隊伍標題、說明、租借代碼、分享代碼都不送；搜尋只回報長度與文字種類。 |
| 後台 | `/admin` 路徑下不送。 |
| 共通參數 | `site_locale`（網址上的站內語言 `zh-TW`／`en`／`ja`）自動加上。來源／媒介沿用 GA4 工作階段歸因，不另外送。 |
| 去重 | 即時計算類（搜尋、篩選、傷害、速度）等狀態停止變動後才送，同一狀態不重複送（`createSettledTracker`）。 |

`page_view` 仍由 `src/router/index.js` 送出，不經過 `trackEvent`；未同意時由 Consent Mode v2 以無 Cookie 訊號處理，這是 Phase 8A 之前就有的行為，沒有更動。

## 事件表

| 事件 | 觸發時機 | 參數 | 位置 |
| --- | --- | --- | --- |
| `pokemon_search` | 名稱搜尋框有文字，停止輸入 1 秒且結果算完。同一字串不重複。 | `search_location`（`pokedex`／`global`）、`query_length`、`query_script`（`kana`／`han`／`latin`／`other`）、`result_count` | `PokemonListPage.vue`、`GlobalSearch.vue` |
| `advanced_filter_apply` | 名稱以外的條件（屬性、第二屬性、招式、特性、種族值、Mega、排序）有任一項，停止變動 1 秒且結果算完。同一組條件不重複；全部清除後再套用會再送。 | `filter_types`（逗號串接：`type,type2,move,ability,stats,mega,sort`）、`filter_count`、`type`／`type2` 比對到屬性表才送，`move`／`ability` 後端查得到資料才送、`sort`、`result_count`、`apply_source`（`url`＝進頁時網址已帶條件，`ui`＝頁面上操作） | `PokemonListPage.vue` |
| `pokemon_detail_view` | 詳情頁資料載入成功（名冊裡有這隻）。同頁切換寶可夢會再送。 | `pokemon`（apiName）、`is_mega`、`tab` | `PokemonDetailPage.vue` |
| `damage_calculate` | 傷害結果出現，且「攻擊方＋防禦方＋招式」組合維持 1.5 秒。同一組合調整努力值、道具、場地不重複送。 | `attacker`、`defender`、`move`（代碼）、`battle_format`（`singles`／`doubles`）、`is_immune`、`calc_source`（進入計算機的方式，依網址判斷：`direct`／`handoff`＝其他工具帶入攻擊方或防禦方／`share_link`＝計算分享連結） | `DamageCalcPage.vue` |
| `speed_compare` | 我方與對手各至少一隻有速度資料，陣容維持 1.5 秒。同一陣容不重複。 | `ally_count`、`foe_count`、`sort_metric` | `SpeedComparePage.vue` |
| `team_create` | 組隊建構器的隊伍從 0 隻變成至少 1 隻。進站時從 localStorage 還原的隊伍不算。 | `method`（`manual`／`showdown_import`／`shared_team`／`local_team`（從這台裝置的隊伍開啟）／`saved_set`（從育成論加入）／`screenshot`（從截圖讀取）） | `useTeamStore.js` |
| `team_save` | 隊伍成功儲存：分享視窗送出成功（`create`）、隊伍頁編輯儲存成功（`update`）、未登入時存到這台裝置（`local`）、我的隊伍頁把本機隊伍上傳到帳號（`upload_local`）。建構器的本機自動儲存不算。 | `method`、`member_count`、`battle_format`、`visibility`（`public`／`private`）、`has_rental_code` | `ShareTeamModal.vue`、`TeamDetailPage.vue`、`MyTeamsPage.vue` |
| `team_share` | 完成一次分享動作：複製分享連結成功（`copy_link`）、複製代碼成功（`copy_code`）、複製或下載 Showdown 文字（`showdown_text`）、下載隊伍總覽圖片（`image`）、儲存或以系統分享面板送出分享卡片（`share_card`；取消分享面板不送）、開啟 X 投稿畫面（`x`）、以系統分享面板分享連結（`native`；取消不送）。複製失敗不送。 | `method`、`member_count` | `ShareTeamModal.vue`、`ShareCardModal.vue`、`ShareActions.vue`、`TeamDetailPage.vue`、`TeamOverview.vue` |
| `content_share` | 分享隊伍以外的內容：複製連結成功（`copy_link`）、開啟 X 投稿畫面（`x`）、系統分享面板送出（`native`）。 | `content_type`（`damage_calc`／`speed_compare`／`pokemon_search`）、`method` | `DamageCalcPage.vue`、`PokemonListPage.vue`、`SpeedComparePage.vue`（經 `ShareActions.vue`） |
| `guide_read` | 攻略文章停留 15 秒。換文章或離開重新計時。（「開啟」由 `page_view` 記錄。） | `guide_slug` | `GuidePage.vue` |
| `language_switch` | 使用者從語言選單換成另一種語言。 | `from_locale`、`to_locale` | `App.vue` |

已知取捨：

- `team_create` 以「空隊 → 有成員」判定，所以清空隊伍後按復原也會算一次。
- `team_save` 的 `create` 來自「分享隊伍」視窗；目前站上把隊伍存到帳號的唯一入口就是這個視窗，設為不公開時等同私人儲存。
- 傷害計算頁的「複製計算連結」不算 `team_share`，由 `content_share`（`content_type=damage_calc`）記錄。
- `method=x` 在開啟 X 的投稿畫面時送出；使用者是否真的發文無從得知。

## 分享連結的來源參數（Phase 7B）

分享出去的網址由 `src/utils/share.js` 的 `withShareSource` 加上三個固定參數，GA4 會自動記為流量來源，不需要另外設定：

| 分享方式 | `utm_source` | `utm_medium` | `utm_campaign` |
| --- | --- | --- | --- |
| X 投稿 | `x` | `social` | `share_<內容類型>` |
| 複製連結 | `copy_link` | `share` | `share_<內容類型>` |
| 系統分享面板 | `native_share` | `share` | `share_<內容類型>` |

內容類型是 `team`、`damage_calc`、`speed_compare`、`pokemon_search`。參數只有這些固定代碼，不含隊伍名稱、代碼或使用者輸入的內容。
在 GA4 看分享帶來的流量：報表 → 獲客 → 流量開發，維度選「工作階段來源／媒介」或「工作階段廣告活動」，篩選 `share_`。

## GA4 後台設定（需人工操作）

1. **自訂維度**（管理 → 自訂定義，範圍＝事件）：至少登記 `site_locale`、`search_location`、`query_script`、`filter_types`、`apply_source`、`method`、`battle_format`、`visibility`、`calc_source`、`guide_slug`、`from_locale`、`to_locale`、`pokemon`。數值參數（`result_count`、`query_length`、`filter_count`、`member_count`、`ally_count`、`foe_count`）視需要登記為自訂指標。沒登記的參數只會出現在 DebugView 與 BigQuery。
2. **關鍵事件**：建議把 `team_save` 與 `team_share` 標為關鍵事件（成功儲存、完成分享）。兩者都只在動作成功後才送，不會把「打開視窗」算進去。

## 用 DebugView 核對

1. 開啟網站並在同意橫幅按「接受」。
2. 在任一頁網址加上 `?ga_debug=1`（例如 `/ja/pokemon?ga_debug=1`）。開頁與每次導覽時會先將此開關記在分頁的 sessionStorage，因此圖鑑篩選改寫網址後仍有效。之後這個分頁送出的核心事件都帶 `debug_mode: true`，直到關閉分頁或開啟 `?ga_debug=0`。
3. GA4 → 管理 → DebugView，依下表操作並核對事件與參數。

| 流程 | 預期事件 |
| --- | --- |
| 圖鑑輸入「ガブ」停 1 秒 | `pokemon_search`：`search_location=pokedex`、`query_script=kana`、`query_length=2` |
| 圖鑑選兩個屬性 + 速度排序 | `advanced_filter_apply`：`filter_types=type,type2,sort`、`apply_source=ui`，只有 1 筆 |
| 點進一隻寶可夢 | `pokemon_detail_view`：`pokemon=<apiName>` |
| 傷害計算選好雙方與招式，再拖努力值 | `damage_calculate` 只有 1 筆 |
| 速度比較加入一隻對手 | `speed_compare` |
| 空隊加入第一隻 | `team_create`：`method=manual` |
| 分享視窗送出 → 複製連結 | `team_save`（`method=create`）→ `team_share`（`method=copy_link`） |
| 攻略文章停留 15 秒 | `guide_read`：`guide_slug=<slug>` |
| 切換語言 | `language_switch`：`from_locale`、`to_locale` |
| 在同意設定改成「拒絕」後重做任一流程 | 沒有新的核心事件 |

每一筆都確認：沒有搜尋字串、隊伍標題或代碼；`site_locale` 與網址語言一致；同一操作沒有重複事件。
