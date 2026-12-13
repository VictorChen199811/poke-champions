# Poke Champions 日本市場開發計畫

更新日期：2026-12-12。目標是在 90 天內挑戰日本每月 1,000 名活躍使用者；以前期自然搜尋、產品體驗與社群擴散為主，暫緩付費廣告。此文件追蹤開發與驗證，流量目標不是成果保證。

## 使用方式

- 勾選項目只在程式合併且驗證完成後改為 `[x]`；開發中保留 `[ ]`，在對應 PR 欄註明狀態。
- 每支 PR 更新「進度總覽」、各階段的完成條件與「最近一次檢查」。部署後再記錄正式環境驗證結果。
- 新功能先核對現有頁面、API 與資料，能擴充就不重做。共用功能同步檢查繁中、英文、日文。
- 90 天 KPI 以正式上線後的同一組 GA4、Search Console 定義追蹤；基準數字來自本次規劃，重新拉數據時須記下日期與口徑。

## 進度總覽

| 階段 | 主題 | 優先級 | 狀態 | 分支／PR | 完成條件摘要 |
| --- | --- | --- | --- | --- | --- |
| Phase 1 | GA4、Search Console 串接 | 已完成 | ✅ 已完成 | 既有實作 | 能讀取基準數據 |
| Phase 2 | 日文 SEO、搜尋摘要、攻略優化 | 已完成 | ✅ 已合併 | [PR #81](https://github.com/VictorChen199811/poke-champions/pull/81) | 日文頁面文案與搜尋入口更新 |
| Phase 3 | 日文假名搜尋、站內導覽 | 已完成 | ✅ 已合併 | [PR #82](https://github.com/VictorChen199811/poke-champions/pull/82) | 假名搜尋、跨語名稱搜尋與導覽捷徑 |
| Phase 4 | 進階寶可夢搜尋 | P0 | ✅ 已合併並部署，2026-12-13 驗收通過（資料載入失敗的回饋以元件測試驗證，見 PR #98） | [PR #84](https://github.com/VictorChen199811/poke-champions/pull/84) | 多條件篩選可在手機使用 |
| Phase 8A | GA4 核心事件 | P0，與 Phase 4 同步 | ✅ 已合併並部署，2026-12-13 驗收通過：十個事件皆在正式站觸發並於 DebugView 核對；GA4 後台設定已完成 | [PR #86](https://github.com/VictorChen199811/poke-champions/pull/86) | 事件可在 DebugView 核對且不含個資 |
| Phase 5 | 技術 SEO 與索引 | P0 | ✅ 已合併並部署，2026-12-13 驗收：SEO 檢查通過；手機版版面位移已修正（PR #95），實際使用者資料待 28 天後確認；INP 待處理 | [PR #85](https://github.com/VictorChen199811/poke-champions/pull/85) | 主要日文頁可索引，標記與 Sitemap 正確 |
| Phase 6A | 寶可夢詳情頁長尾 SEO | P1 | ✅ 已合併並部署（Google 收錄待追蹤） | [PR #88](https://github.com/VictorChen199811/poke-champions/pull/88) | 詳情頁有資料對應的日文標題與內容 |
| Phase 6B | 日文攻略 | P1 | ⬜ 待開始 | `feat/ja-guides` | 既有文章優化並補足未涵蓋主題 |
| Phase 7A | 隊伍分享卡片 | P1 | ⬜ 待開始 | `feat/team-share-card` | 可下載適合分享到 X 的日文隊伍圖片 |
| Phase 7B | 社群分享 | P1 | ⬜ 待開始 | `feat/social-sharing` | 分享網址、預覽及來源追蹤可用 |
| Phase 7C | 玩家公開隊伍與收藏 | 後續評估 | ⬜ 未排期 | `feat/community-teams` | 需求、管理與資料權限先確認 |
| Phase 8B | 留存分析 | P1 | ⬜ 待開始 | 待定 | 能按語言與來源檢視回訪及功能使用 |

## Phase 4｜進階寶可夢搜尋

預估 3–5 天。先前 Search Console 數據顯示，六組搜尋與編成相關關鍵字有 1,617 次曝光、5 次點擊，故優先改善搜尋體驗。先盤點圖鑑既有名稱、單屬性與 Mega 篩選，確認後端是否已有「招式／特性 → 寶可夢」關聯及種族值欄位。既有能力優先接到同一套詳細搜尋。

**盤點紀錄（2026-12-12）：** 圖鑑已有名稱、單屬性、Mega 篩選及網址還原；`GET /api/roster/pokemon` 包含六項種族值和 `statsSynced`。招式已有 `/moves/{name}/pokemon` 反查；特性僅有寶可夢個別查詢，需補特性反查。進階選項只載入有關聯的名稱；種族值未同步的寶可夢不參與範圍篩選，招式／特性關聯缺值須向使用者提示。圖鑑 canonical 已以路徑產生，不含篩選參數。

### P0 功能

- [x] 盤點圖鑑前端、名冊 API、招式與特性資料的完整度；記錄缺值、查詢成本及目前反查能力。
- [x] 複合屬性篩選（タイプ検索）：可選兩個屬性，明確顯示「同時符合」的規則。
- [x] 招式反查（覚える技から検索）：依可學招式縮小寶可夢清單。
- [x] 特性反查（特性から検索）：依一般或隱藏特性縮小清單，資料不足時顯示清楚狀態。
- [x] 種族值範圍篩選（種族値検索）：HP、攻擊、防禦、特攻、特防、速度分別設定範圍。
- [x] 速度排序（素早さ順）：至少支援升冪、降冪，並定義同速時的穩定次序。
- [x] 多條件交叉搜尋（詳細検索）：名稱、屬性、招式、特性、種族值可一起使用；重設可一次清除條件。

### P1／P2 功能

- [x] P1：條件寫入網址，重整、上一頁、分享連結後可還原；搜尋參數須與 Phase 5 的 canonical 策略一致。
- [x] P1：手機版「絞り込み」面板可操作全部條件，選中狀態與結果數清楚可見。
- [x] P2：常用搜尋條件收藏；先確定儲存位置、跨裝置需求與清除方式。

**完成條件：** 常見日文搜尋情境（名稱／雙屬性／招式／特性／速度）有正確結果；交叉條件、空結果與資料載入失敗有明確回饋；繁中、英文、日文文字及手機操作均驗證。不要把使用者自由輸入傳到分析事件。

**正式環境抽查（2026-12-13，PR #84 已合併並部署）：** 以網址帶條件的方式在 `/ja/pokemon` 核對。

| 情境 | 結果 |
| --- | --- |
| `type=dragon&type2=ground&move=earthquake&ability=rough-skin&speedMin=100&sort=speed-desc` | 377 件中 1 件（ガブリアス）；重新載入後各欄位依網址還原 |
| `type=fire&type2=flying&sort=speed-asc` | 3 件，依速度由低到高（リザードン、メガリザードンY、ファイアロー） |
| `type=fire&type2=water&hpMin=250` | 顯示「条件に一致するポケモンが見つかりません」 |
| 帶條件的網址 | canonical 指向 `/ja/pokemon`；主控台沒有錯誤 |
| 手機寬度 375px | 「絞り込み・詳細検索」面板可展開、沒有橫向溢出 |

**驗收（2026-12-13，正式站，實際操作介面）**

| 項目 | 結果 |
| --- | --- |
| 名稱搜尋 | 輸入「ガブ」「garchomp」各得 3 件（ガブリアス三種型態） |
| 雙屬性、招式、特性 | ドラゴン＋じめん 3 件；再加じしん 3 件；再加さめはだ 1 件 |
| 種族值範圍 | すばやさ下限 100 生效；HP 下限 150 得 3 件（含剛好 150 的ヘイラッシャ，邊界值包含在內） |
| 速度排序 | 升冪、降冪皆正確；同速時依圖鑑編號排序 |
| 結果正確性 | 另外從正式站 376 個日文詳情頁算出預期名單：「ドラゴン＋じしん＋すばやさ 100 以上」12 隻，與畫面的名單和順序完全相同；ドラゴン／じめん 3 隻、ほのお／ひこう 3 隻也相同 |
| 清除與收藏條件 | 「条件をすべてクリア」清空所有欄位與網址參數；收藏條件可儲存、套用（還原成同一組條件與結果）、刪除 |
| 空結果 | 顯示「条件に一致するポケモンが見つかりません」 |
| 繁中、英文 | 切換語言後條件保留，面板標籤全部有翻譯，沒有未翻譯的鍵值 |
| 手機寬度 375px | 面板內逐項操作屬性、第二屬性、招式、速度下限、排序皆可用；沒有橫向溢出，沒有高度低於 40px 的控制項；結果數固定在上方可見 |
| 分析事件 | 只送長度、文字種類與代碼，沒有送出搜尋字串 |

發現的問題與未涵蓋：

- 種族值下限大於上限時（例如 HP 150–100）只顯示一般的空結果訊息，沒有提示範圍填反。→ 已由 [PR #97](https://github.com/VictorChen199811/poke-champions/pull/97) 修正（2026-12-13 合併並部署）：欄位旁與空結果區顯示提示（三語），不自動對調數值。正式站 375px 寬驗證：HP 150–100 顯示「下限が上限を超えています。」，兩個輸入框標為 `aria-invalid`，沒有橫向溢出。
- 「資料載入失敗有明確回饋」沒有在正式站驗證（無法在正式站製造失敗）。→ [PR #98](https://github.com/VictorChen199811/poke-champions/pull/98)（2026-12-13 合併）補上元件測試：名冊、招式關聯、特性關聯載入失敗時都顯示錯誤訊息，不是空結果狀態；現有行為正確，沒有改程式。
- 驗收時存了一筆測試用的收藏條件，已刪除。

## Phase 8A｜GA4 核心功能事件

與 Phase 4 同步進行，避免進階搜尋上線後無法衡量使用情況。先盤點現有 GA4 初始化、同意狀態與事件封裝；只在適當同意狀態下送出事件。

- [x] 建立共用事件函式與事件名稱、參數表；事件不得包含姓名、隊伍私密內容或未處理的自由輸入。
- [x] 搜尋：`pokemon_search`、`advanced_filter_apply`、`pokemon_detail_view`。
- [x] 工具：`damage_calculate`、`speed_compare`。
- [x] 隊伍：`team_create`、`team_save`、`team_share`。
- [x] 內容與語言：`guide_read`、`language_switch`。
- [x] 用 GA4 DebugView 核對觸發時機、重複事件、語言與來源參數；將成功儲存及完成分享評估為關鍵事件。

**完成條件：** 每個事件的觸發時機和參數有文件可查，未同意分析時不送出；DebugView 可重現核心流程，且不傳個資。

**狀態（2026-12-13）：** [PR #86](https://github.com/VictorChen199811/poke-champions/pull/86) 已於 2026-12-12 合併並部署。第一次驗收結果見下表；當時未完成的「隊伍」與「DebugView／關鍵事件」兩項，已在同日的「DebugView 完整核對」補完。

**驗收（2026-12-13，正式站）：** 在已同意分析的瀏覽器操作各流程，讀取頁面送進 `dataLayer` 的事件與參數。

| 事件 | 結果 |
| --- | --- |
| `pokemon_search` | 通過：`search_location=pokedex`、`query_length`、`query_script`（kana／latin）、`result_count`；沒有搜尋字串 |
| `advanced_filter_apply` | 通過：`filter_types`、`filter_count`、各條件代碼、`apply_source=ui`；每組條件一筆 |
| `pokemon_detail_view` | 通過：`pokemon=talonflame`、`is_mega=false`、`tab=stats` |
| `damage_calculate` | 通過：`attacker`、`defender`、`move=stone-edge`、`calc_source=handoff`；之後切換天候沒有再送 |
| `speed_compare` | 通過：`ally_count=5`、`foe_count=1`、`sort_metric` |
| `team_create` | 通過：空隊加入第一隻時送出 `method=manual` |
| `guide_read` | 通過：攻略頁停留 15 秒後送出 `guide_slug=ev-training` |
| `language_switch` | 通過：`from_locale`、`to_locale` 正確（`site_locale` 是切換前的語言） |
| `team_save`、`team_share` | 未驗：需要在正式站實際建立或分享隊伍，會寫入正式資料 |
| 未同意時 | 通過：同意狀態改為拒絕後操作搜尋，沒有任何核心事件；只有 Consent Mode 的無 Cookie `page_view` |
| DebugView | 部分通過：GA4 DebugView 收到帶除錯標記的 `guide_read`、`team_create` 各一筆 |

發現的問題：

- `?ga_debug=1` 在圖鑑頁不會生效：除錯旗標是在送出事件時才從網址讀取，而圖鑑頁一操作就改寫網址參數，旗標還沒記下就消失。`docs/analytics-events.md` 舉的例子正是 `/ja/pokemon?ga_debug=1`。在攻略頁開啟則正常。應改成進站時就讀取。
- GA4 後台的自訂維度是 0 個，也沒有關鍵事件：文件列的後台人工設定還沒做，事件參數目前無法在報表中使用。
- 因為上一點的除錯旗標問題，驗收時在圖鑑、詳情、傷害計算、速度比較頁送出的十來筆事件沒有除錯標記，已進入 GA4 正式資料。

**後續處理（2026-12-13）**

| 項目 | 狀態 |
| --- | --- |
| GA4 自訂維度 | 已在 GA4 後台建立 13 個事件範圍的維度：`site_locale`、`search_location`、`query_script`、`filter_types`、`apply_source`、`method`、`battle_format`、`visibility`、`calc_source`、`guide_slug`、`from_locale`、`to_locale`、`pokemon`。只對建立之後收到的事件生效，報表約 24–48 小時後可用。數值參數沒有建立自訂指標 |
| GA4 關鍵事件 | 已把 `team_save`、`team_share` 登記為重要事件（以「使用程式碼建立」登記名稱）；不設定預設金額，計算方式為每個事件一次 |
| `?ga_debug=1` 在圖鑑頁不生效 | 已由 [PR #97](https://github.com/VictorChen199811/poke-champions/pull/97) 修正（2026-12-13 合併並部署）：改成進站與每次導覽時讀取旗標。正式站驗證：以 `/ja/pokemon?ga_debug=1` 進站後輸入搜尋文字，網址參數被改寫後送出的 `pokemon_search`、`advanced_filter_apply` 都帶 `debug_mode: true`；`?ga_debug=0` 會清除旗標 |
| `team_save`、`team_share` | PR #97 對照文件檢查了呼叫處的觸發時機、`method` 值與參數，沒有發現不符，並補上參數白名單測試。仍未在正式站實際觸發過 |

程式修正由 Codex 實作，經檢查與本機瀏覽器驗證後提交。

**DebugView 完整核對（2026-12-13，除錯旗標修正部署後）：** 以 `?ga_debug=1` 在正式站依文件流程操作，十個事件全部帶 `debug_mode: true`，GA4 DebugView 過去 30 分鐘的事件清單全部出現。

| 事件 | 核對到的內容 |
| --- | --- |
| `guide_read` | `guide_slug=ev-training` |
| `pokemon_search` | `search_location=pokedex`、`query_length=2`、`query_script=kana`；沒有搜尋字串 |
| `advanced_filter_apply` | `filter_types=type,type2,sort`、`apply_source=ui`，只有 1 筆 |
| `pokemon_detail_view` | `pokemon=garchomp` |
| `language_switch` | ja→en、en→ja 各 1 筆 |
| `damage_calculate` | 選定招式後 1 筆；之後切換天候沒有再送 |
| `speed_compare` | `ally_count=5`、`foe_count=1` |
| `team_create` | `method=manual` |
| `team_save` | `method=create`、`visibility=private`、`member_count=1`、`has_rental_code=false`；沒有隊伍名稱 |
| `team_share` | `method=copy_link`、`member_count=1` |

- `team_save`、`team_share` 在 DebugView 被計為 2 筆重要事件，關鍵事件設定已生效。
- 測試用隊伍設為不公開，核對後已刪除（刪除後該網址顯示找不到隊伍）；瀏覽器端的組隊資料測試前備份、測試後還原。

**實作紀錄（`feat/analytics-events`）：** 事件表、觸發時機、GA4 後台設定與 DebugView 核對步驟在 `poke-champions-frontend/docs/analytics-events.md`；共用函式為 `src/utils/analytics.js`（未同意不送、參數白名單、字串只收代碼格式）。本機以攔截 `gtag` 的方式核對過全部十個事件（含登入後的 `team_save` 建立／更新、`team_share` 複製連結／Showdown 文字，以及圖鑑與全站搜尋兩處的 `pokemon_search`）與未同意不送；`team_share` 的 `copy_code`、`image` 兩種方式未實測。自訂維度登記、關鍵事件設定與 DebugView 核對要在部署後於 GA4 後台進行。

## Phase 5｜技術 SEO 與索引

預估 3–5 天。優先檢查 `/ja`、`/ja/pokemon`、`/ja/team-builder`、`/ja/damage-calc`、`/ja/speed-tiers`、`/ja/types`。

- [x] 比對爬蟲取得的原始 HTML、JavaScript 執行後內容與 Google 實際索引／搜尋摘要。
- [x] 評估並實作主要頁面的預渲染；確認建置與部署環境都能產生相同結果。
- [x] 驗證 canonical、`hreflang`、`x-default` 與三語互指。
- [x] 驗證正式環境 Sitemap，尤其寶可夢詳情頁；記錄頁數及缺漏原因。
- [x] 為適合的頁面加入與可見內容一致的 JSON-LD。
- [x] 優化日文麵包屑導覽，保持可點擊且符合頁面層級。
- [x] 檢查手機版 Core Web Vitals，先修影響最大的資源與版面位移。
- [x] 定義篩選網址的索引策略，避免搜尋參數形成重複頁面。

**完成條件：** 六個優先頁面的原始 HTML、預渲染、canonical、`hreflang`、結構化資料與 Sitemap 有可重複的檢查結果；正式環境與本機結果分開記錄。

### 驗收（2026-12-13，正式站）

| 項目 | 結果 |
| --- | --- |
| `npm run seo:check -- --base https://victorpoke-champions.com --all --pokemon all` | 固定頁面 87/87、sitemap 1,215 個網址、詳情頁 1,128/1,128 通過 |
| 六個優先日文頁的原始 HTML | 皆為 200；`lang=ja`、canonical 指向自己、hreflang 4 筆、有 h1；JSON-LD：`/ja` 為 WebSite，`/ja/pokemon` 為 CollectionPage＋BreadcrumbList，其餘四頁為 WebApplication＋BreadcrumbList |
| 篩選網址 | `/ja/pokemon?type=…` 的 canonical 指向 `/ja/pokemon`；`/ja/damage-calc?attacker=…`、`/ja/speed-compare?foe=…` 為 `noindex,follow` |
| 麵包屑 | 圖鑑、詳情頁（ホーム › 図鑑 › ファイアロー）顯示正確且可點擊 |
| Search Console 收錄 | `/ja/pokemon`（12/12 為重複網頁、未收錄）與 `/ja/types`（12/12 為已檢索未收錄）現在都是「網頁已編入索引」，導覽標記各偵測到 1 個有效項目。索引涵蓋範圍報表的資料停在 12/7（已收錄 378、未收錄 164），還沒反映 Phase 5 |
| 手機版 Core Web Vitals（PageSpeed Insights，`/ja`） | 實際使用者資料（近 28 天）評估為**不及格**：LCP 1.7 秒（良好）、INP 237 毫秒（需改善；良好為 200 以下）、CLS 0.4（不良；良好為 0.1 以下，超過 0.25 為不良）。實驗室：效能 74、FCP 1.6 秒、LCP 15.2 秒、TBT 20 毫秒、CLS 0.001 |

Core Web Vitals 的說明與待辦：

- 實際使用者資料的 28 天區間大部分在 Phase 5 部署（12/12）之前，尚未反映這次的改動；PageSpeed 畫面上無法確認該數據是單一網址還是整個網站的。
- 實際使用者的 CLS 0.4 與實驗室的 0.001 差距很大，表示位移發生在實驗室沒有重現的情況（例如已登入、有資料載入後的版面變化），需要另外找出來源。
- 實驗室的 LCP 元素是同意橫幅的說明文字，15.2 秒是橫幅較晚出現造成的。
- 首頁的寶可夢圖示直接載入官方圖鑑的 570×570 原圖卻只顯示 70×70，5 張共約 840 KiB，且沒有快取標頭。
- 字型樣式表仍被判定為阻斷算繪（約 780 毫秒）。

### 版面位移修正（2026-12-13，[PR #95](https://github.com/VictorChen199811/poke-champions/pull/95) 已合併並部署）

**原因：** 資料載入中時主內容很短，手機上高 415px 的頁尾出現在畫面中段，內容載入後被整塊推出畫面。實驗室量的是首頁，首頁沒有這個載入狀態，所以量不到。圖鑑清單下方的工具說明區塊有同樣的問題。

**修正：** 主內容加上至少一個畫面高度（`App.vue` 的 `.main-content`）；圖鑑清單載入中的區塊也先佔一個畫面高度（`PokemonListPage.vue`）。

**正式站量測（375px 寬，`layout-shift` 累計值）：**

| 頁面 | 修正前 | 修正後 |
| --- | --- | --- |
| `/zh-TW/pokemon/garchomp` | 0.59（頁尾單次 0.54） | 0.0006 |
| `/zh-TW/pokemon` | 0.07–0.37 | 0.0006 |
| `/zh-TW/team-builder` | 最高 0.51 | 0.0006 |
| `/ja/pokemon/garchomp-mega` | 未量 | 0.0006 |
| `/ja` | 未量（`/zh-TW` 為 0.0006） | 0.0006 |

修正前圖鑑與組隊頁的數字是範圍，因為部分位移落在操作後 0.5 秒內而被瀏覽器排除；連線較慢的使用者不會被排除。

尚未完成：

- 實際使用者資料是 28 天滾動的，要到 2027-01 中旬才會完全反映；屆時重看 PageSpeed 與 Search Console 的網站體驗核心指標報表。
- INP 237 毫秒（需改善）：PR #97（2026-12-13 合併並部署）在圖鑑卡片加上 `v-memo`，是依程式碼推測的低風險改善，沒有效能剖析資料，成效要看之後的實際使用者資料。未實作的建議：名稱搜尋加上延遲計算、減少詳情頁的連鎖重算。
- 內容很短的頁面現在要捲動才看得到頁尾。
- 驗收時列出的改善項目，處理狀況如下（[PR #98](https://github.com/VictorChen199811/poke-champions/pull/98)，2026-12-13 合併並部署；由 Codex 實作，經檢查與本機瀏覽器驗證，部署後在正式站再驗證一次）：
  - 圖鑑名稱搜尋：名稱正規化結果快取、卡片清單延後 100 毫秒更新。正式站驗證：「ガブ」「がぶ」各 3 件、「mega char」2 件、清空後 377 件，網址同步正常，`pokemon_search` 事件照常送出。
  - 詳情頁能力值：調整能力點數時不再重算種族值與性格的部分。正式站驗證：ガブリアス的速度加滿為 154、HP 加 1 為 184，其餘數值不變。
  - 圖示字型樣式表：改為不阻斷算繪，字型載入前圖示維持隱藏。正式站驗證：原始 HTML 的樣式表為 `media="print"` 並附 `<noscript>` 備援，載入後切回 `all`，圖示正常顯示。
  - 首頁寶可夢圖示：加上尺寸屬性與非同步解碼（正式站已確認）。圖片仍是外部主機的 570×570 原圖，傳輸量沒有改善；需要有確認過的小尺寸來源才能解決。
  - 找不到的寶可夢／賽事詳情頁：標為 `noindex,follow` 且不輸出 JSON-LD。正式站驗證：`/ja/pokemon/not-a-pokemon`、`/ja/tournaments/does-not-exist` 皆為 `noindex,follow`、沒有 JSON-LD；存在的 `/ja/pokemon/garchomp` 仍為 `index,follow`。HTTP 狀態仍是 200，要回傳真正的 404 需要調整 Hosting 規則，未處理。
  - 同意橫幅較晚出現：原因是 App 要等語言檔載入才掛載。Codex 提出的把文字縮到 12px 沒有量測依據且降低可讀性，未採用；此項未解決。
  - 賽事詳情頁加入 sitemap：已實作但沒有送出，留在本機分支 `feat/sitemap-tournaments`。正式資料下會加入 1,813 場賽事（5,439 個網址），而這些頁面的原始 HTML 與標題目前都是通用外殼（標題一律是「大会順位表 — Poké Champions」），2026-12-13 決定暫不加入：等賽事頁有各自的標題與預渲染內容後再列入，避免多出大量被判為重複的網址。

### 實作紀錄（2026-12-12，PR #85 已合併）

**做法**

- 單一資料來源 `poke-champions-frontend/src/seo/site.js`：可索引的固定頁面清單（29 頁）、標題、麵包屑層級、JSON-LD、hreflang、篩選網址規則。瀏覽器端（`src/seo/runtime.js`）、建置端（`scripts/seoBuild.mjs`）、檢查腳本（`scripts/seo-check.mjs`）共用；單元測試會比對它和路由是否一致。
- 預渲染：評估後不用無頭瀏覽器整頁渲染（頁面內容來自後端 API，建置機器與正式環境的產出不會相同）。改成建置時用 repo 內的翻譯檔，為 29 頁 × 3 語言各寫一份 HTML：該語言的 `<html lang>`、title、description、canonical、hreflang、Open Graph、JSON-LD，`#app` 內放標題、說明、麵包屑與站內連結（攻略文章放全文）。同一個 commit 在任何環境的產出相同。Firebase Hosting 的 `cleanUrls` 直接回這些檔案；寶可夢詳情等動態頁仍回 `index.html`，由 JavaScript 寫入標記。
- Sitemap 改由同一份頁面清單在建置時產生（原本手寫的 `public/sitemap.xml` 已移除），寶可夢詳情頁照舊取自名冊 API。
- JSON-LD：首頁 `WebSite`、工具頁 `WebApplication`、列表頁 `CollectionPage`、攻略 `Article`（含頁面上顯示的更新日期）、其餘 `WebPage`／`AboutPage`；首頁以外都有 `BreadcrumbList`。
- 麵包屑：新增全站麵包屑（`AppBreadcrumb.vue`），例如「ホーム › 図鑑 › ガブリアス」「ホーム › 攻略ガイド › 文章標題」；和 JSON-LD 是同一份資料。
- 篩選網址策略：canonical 一律不帶查詢參數，篩選／分頁／分頁籤收斂到同一頁；自由輸入或操作狀態類參數（`q`、`calc`、`attacker`、`defender`、`add`、`foe`、`highlight`）加 `noindex,follow`。Phase 4 新增的參數：一般篩選不用動，自由輸入類要加進 `NOINDEX_QUERY_PARAMS`。canonical 同時去掉結尾斜線。
- 手機載入：頁面改為各自一個 chunk、語言檔只載入當前語言（預渲染頁加 `modulepreload`）、文字字型樣式表不再擋住首次繪製。

**檢查方式（可重複）**

- 本機：`npm run build` 後 `npm run seo:check -- --all`；CI 與部署流程在建置後都會跑，不通過不部署。
- 正式環境：`npm run seo:check -- --base https://victorpoke-champions.com`（加 `--all` 檢查全部固定頁面）。

**本機結果（2026-12-12，建置結果 + Firebase Hosting 模擬器）**

| 項目 | 結果 |
| --- | --- |
| 原始 HTML（不執行 JavaScript） | 29 頁 × 3 語言共 87 頁全數通過：語言、title、description、canonical、hreflang（三語 + x-default 互指）、JSON-LD、`#app` 內有 h1 與站內連結 |
| Hosting 回應 | `/ja`、`/ja/pokemon`、`/ja/guide/ev-training` 直接回預渲染檔（200，無轉址）；`/ja/pokemon/garchomp`、帶結尾斜線的網址回 `index.html` |
| JavaScript 執行後 | `/ja/pokemon`、`/ja/pokemon/garchomp/`、`/ja/guide/ev-training`、`/en/damage-calc`（由日文切換）的 head 與麵包屑正確；`/ja/pokemon?q=…` 為 `noindex,follow` 且 canonical 指向 `/ja/pokemon` |
| Sitemap | 1,215 個網址：固定頁面 87、寶可夢 376 隻 × 3 語言，無重複，每筆 4 個 hreflang |
| 首頁載入的 JavaScript（gzip） | 408 KB → 218 KB（主程式 166 KB + 日文語言檔 52 KB）；主樣式表 35 KB → 9 KB |
| CLS（手機尺寸 375×812，`/ja`） | 0（本機無節流，僅供比對前後；不是 Lighthouse 或實際使用者數據） |

**正式環境結果（2026-12-12，本分支部署前的基準）**

| 項目 | 結果 |
| --- | --- |
| 原始 HTML | 六個優先頁面 × 3 語言共 18 頁全數不符：每個網址都回同一份外殼（`lang="zh-Hant"`、繁中 title 與 description、沒有 canonical／hreflang／JSON-LD、`#app` 是空的），標記要等 JavaScript 執行後才寫入 |
| 不存在的網址 | `/ja/does-not-exist` 回 200（soft 404，靠 JavaScript 加 noindex） |
| Sitemap | 1,215 個網址（固定頁面 87、寶可夢 376 隻 × 3 語言），通過 |

**正式環境結果（2026-12-12，PR #85 部署後）**

| 項目 | 結果 |
| --- | --- |
| 原始 HTML | `npm run seo:check -- --base https://victorpoke-champions.com --all`：29 頁 × 3 語言共 87 頁全數通過（部署前 0/18） |
| Sitemap | 1,215 個網址，通過；Search Console 已重新提交，狀態「成功」，上次讀取 2026-12-12，探索到 1,215 個網頁 |
| Google 線上測試 `/ja` | 可編入索引；Google 取得的 HTML 為 `lang="ja"`、日文 title、canonical 指向 `/ja` |
| Google 線上測試 `/ja/types` | 可編入索引；強化項目「導覽標記：偵測到 1 個有效的項目」（麵包屑 JSON-LD 被讀到） |

**Search Console 網址審查（2026-12-12，部署後、Google 重新檢索前的索引狀態）**

六頁都已按「要求建立索引」，全部顯示「已將網址加入優先檢索佇列」。

| 網址 | 要求前的索引狀態 |
| --- | --- |
| `/ja` | 已編入索引 |
| `/ja/pokemon` | 未編入索引：重複網頁，Google 所選的標準網址是 `/en/types`（上次檢索 2026-12-02，當時所有網址回同一份外殼） |
| `/ja/team-builder` | 已編入索引 |
| `/ja/damage-calc` | 已編入索引 |
| `/ja/speed-tiers` | 已編入索引 |
| `/ja/types` | 未編入索引：已檢索、目前尚未建立索引（上次檢索 2026-12-12 下午，部署前） |

**後續追蹤**

- 一到兩週後重新審查 `/ja/pokemon` 與 `/ja/types`，確認已編入索引、Google 所選的標準網址和宣告的相同；同時看「網頁」索引報表的重複網頁數量與「導覽標記」強化項目報表。
- Core Web Vitals：只有本機的資源大小與 CLS 比對。Lighthouse／PageSpeed 的手機分數尚未取得；Search Console 的 Core Web Vitals 報表要累積約 28 天的實際使用者數據才會反映這次的改動。
- Sitemap 不含賽事詳情頁（`/tournaments/:id`，可索引但未列入）；寶可夢詳情頁沒有預渲染，原始 HTML 仍是通用外殼（標題屬 Phase 6A）。
- 不存在的網址仍回 200；要回真正的 404 需把 Hosting 的 rewrite 改成白名單，這次沒有動。

## Phase 6｜日文長尾內容

預估 5–7 天。文章發布前確認遊戲版本與規則；已有相同主題時先改善原文，不建立重複頁。

### 寶可夢個別頁面（`seo/pokemon-detail`）

- [x] 依實際資料產生日文標題與摘要，例如「ガブリアスの種族値・弱点・覚える技｜ポケモンチャンピオンズ」。
- [x] 盤點並補強種族值與排名、屬性弱點及抗性、可學招式、特性說明、速度實數值。
- [x] 提供傷害計算、加入隊伍與相關寶可夢比較的有效入口。
- [ ] 驗證資料缺漏時不產生誤導內容，並核對個別頁面的索引與內部連結。（資料缺漏與內部連結已驗證；Google 實際收錄狀況尚未核對）

#### 實作紀錄（2026-12-12，分支 `seo/pokemon-detail`，PR #88 於 2026-12-13 合併）

**盤點**

- 詳情頁原本就有：種族值與 Lv.50 實數值、能力點數試算、屬性相剋（可套用特性）、可學招式表、特性說明、速度線參考、賽事／積分使用率，以及帶到組隊、傷害計算、速度比較的捷徑。
- 缺的是：依資料產生的標題與摘要（原本每一隻都是「ポケモン詳細 — Poké Champions」）、種族值排名、相關寶可夢的入口，以及不執行 JavaScript 就看得到的內容。
- 名冊資料（2026-12-12，376 隻）：能力值、相性、招式、特性沒有缺漏。日文名沒有型態資訊，メガシンカ、地區型態、ロトム各型態等共 100 組和原型同名；中文、英文各有 2 組同名。

**做法**

- 標題、h1、摘要由 `src/seo/pokemon.js` 依資料產生，瀏覽器端與建置端共用。例：「ガブリアスの種族値・弱点・覚える技｜ポケモンチャンピオンズ」；摘要列出屬性、種族值合計、速度、弱點（4 倍另外標示）、特性、招式數。沒有的資料不寫：能力值未同步就不提種族值，沒有相性資料就不提弱點，依此類推。
- 型態名稱：`src/data/pokemonFormLabels.js` 依 apiName 補上メガ、アローラのすがた等，避免不同型態的頁面同名。這是前端的補充資料；後端名稱補齊型態後可以移除對應項目。詳情頁的 h1、麵包屑、相關寶可夢連結都用補過的名稱。
- 詳情頁新增：速度種族值與種族值合計在名冊中的排名；「相關寶可夢」區塊（屬性組合相同、速度相近，各最多 6 隻），連到其他詳情頁。
- 預渲染：建置時向名冊 API 取每一隻的相性、招式、特性（先用批次端點 `GET /api/roster/pokemon/details` 一次取回；後端沒有這個端點或請求失敗時退回逐隻請求，同時最多 8 個、約 20 秒），為 376 隻 × 3 語言各寫一份 HTML。內容包含種族值與排名、Lv.50 速度實數值、相性、特性說明、招式表、工具入口、相關寶可夢；某項資料取不到就不輸出那個區塊。API 取不到時不預渲染詳情頁，建置照常完成。
- `npm run seo:check` 增加詳情頁檢查：語言、canonical、hreflang、麵包屑 JSON-LD、標題不是通用標題、同語言內標題不重複、原始 HTML 有 h1。本機檢查全部，正式環境預設抽 5 隻（`--pokemon all` 檢查全部）。

**本機結果（2026-12-12，建置結果 + Firebase Hosting 模擬器）**

| 項目 | 結果 |
| --- | --- |
| 原始 HTML | 376 隻 × 3 語言共 1,128 頁全數通過，同語言內沒有重複標題 |
| JavaScript 執行後 | `/ja/pokemon/garchomp-mega`、`/en/pokemon/garchomp`：標題與摘要和原始 HTML 完全相同；排名、相關寶可夢、麵包屑正確，主控台沒有錯誤 |
| 資料缺漏 | 單元測試涵蓋：沒有能力值、相性、招式、特性時，標題與內容不出現對應項目，也不留空表格 |
| 建置結果大小 | `dist` 約 28 MB（多 1,128 個 HTML 檔，每個約 19 KB） |

**正式環境（2026-12-12，本分支部署前的基準）**

- 抽查 5 隻 × 3 語言共 15 頁全數不符：原始 HTML 是通用外殼，沒有該隻寶可夢的標題、canonical、hreflang 或內容。

**正式環境（2026-12-13，PR #88 合併並部署後）**

| 項目 | 結果 |
| --- | --- |
| 部署 | 前端、後端部署流程皆成功（合併提交 `eaf92d4`） |
| `npm run seo:check -- --base https://victorpoke-champions.com --all --pokemon all` | 固定頁面 87/87、sitemap（1,215 個網址）、詳情頁 1,128/1,128 全數通過 |
| 這次前端建置取資料的方式 | 逐隻請求（17.4 秒）：前後端同時部署，建置當下後端的批次端點還沒上線，回 404 後走退路。下一次前端部署起會用批次端點。2026-12-13 PR #95 的部署已確認走批次端點：376 隻 × 3 語言 3.6 秒，沒有退回逐隻請求 |
| 批次端點 `GET /api/roster/pokemon/details` | 376 隻、招式字典 521 筆、特性字典 228 筆；回應 2.26 MB（未壓縮傳輸；gzip 後約 198 KB），三次請求 1.2–2.0 秒 |
| 批次與逐隻端點比對 | 抽 21 隻：相性、招式、特性內容全部相同；其中 8 隻的招式順序不同（逐隻端點沒有指定排序，批次端點依關聯建立順序） |

**尚未完成／需要人工確認**

- 在 Search Console 抽幾隻做網址審查，並在 1–2 週後核對詳情頁的收錄狀況。
- 批次端點的回應沒有 gzip 壓縮；目前只有建置時用到，影響不大，若之後給瀏覽器端使用再開啟壓縮。
- 型態的日文名稱是依公式名稱手動整理的（25 種結尾 + ロトム 5 種），請確認用字；根本解法是後端名冊的名稱帶上型態。
- 後端新增批次端點 `GET /api/roster/pokemon/details`（招式、特性各放一份字典，每隻寶可夢只列 slug 與關聯欄位；相性改成屬性表與相剋表各查一次）。本機以臨時 Postgres 加兩隻測試資料確認（正式環境的量測見上表）：批次回應展開後與 `/pokemon/{apiName}/matchup`、`/moves`、`/abilities` 逐欄相同。後端部署後建置只需 2 個請求；後端還沒部署時，前端建置自動退回逐隻請求（約 1,130 個），已用正式站資料確認這條路也能產出全部 1,128 頁。
- 部署的檔案數增加約 1,130 個。
- 詳情頁沒有加寶可夢專屬的 JSON-LD（只有麵包屑）：schema.org 沒有對應遊戲角色資料的類型，硬套會和頁面內容不符。

### 攻略主題（`feat/ja-guides`）

- [ ] 素早さ実数値一覧；素早さを下げる技一覧と使い方。
- [ ] パーティの組み方；ダメージ計算の使い方。
- [ ] 初心者向けタイプ相性の覚え方；ダブルバトルの選出の考え方。
- [ ] おいかぜ・トリックルーム対策；確定1発・乱数1発の見方。
- [ ] ポケモンの弱点を調べる方法；パーティのタイプ補完を考える方法。

**完成條件：** 每個主題有對應的既有或新文章、正確版本資訊、可用的工具內部連結與日文審校；發布後檢查索引與搜尋成效。

## Phase 7｜日本社群分享

### 隊伍分享卡片（`feat/team-share-card`）

- [ ] 盤點現有隊伍 PNG 匯出與分享連結，沿用可用的產圖流程。
- [ ] 設計適合 X 分享的圖片：六名成員、隊伍名稱、必要的屬性分析、站點標識；缺資料時仍可輸出。
- [ ] 提供日文文案與「画像保存」，並確認繁中、英文排版和手機下載。

### 分享與來源追蹤（`feat/social-sharing`）

- [ ] X 分享、網址複製、傷害計算結果分享、速度比較結果分享、搜尋條件分享。
- [ ] 日文 Open Graph 預覽與分享網址來源追蹤；避免把私密隊伍資料放入公開參數。
- [ ] 驗證實際分享網址的預覽、開啟結果與 `team_share` 等事件。

### 玩家投稿（`feat/community-teams`，未排期）

- [ ] 先評估熱門構築、公開隊伍、收藏／複製、隊伍評價與賽季熱門構築的需求。
- [ ] 確認公開權限、刪除／修改、檢舉與管理流程後再排實作。

**完成條件：** 圖片和連結在手機及 X 預覽可用；分享後回到正確內容，來源可量測，且不意外公開私人資料。

## Phase 8B｜留存分析與成長檢查

- [ ] 建立按日本地區、語言、自然搜尋來源觀察的固定報表；區分活躍使用者與造訪次數。
- [ ] 檢查搜尋 → 詳情 → 工具 → 建隊 → 儲存／分享的事件漏斗及回訪。
- [ ] 每次功能上線後記錄 7 天與 28 天數據，與上線前同口徑比較，再調整下一輪優先序。

### 90 天挑戰目標

以下基準來自本次規劃所附的先前 28 天數據；開始追蹤時需重新確認日期範圍、地區與指標定義。**第 0 天**定為 Phase 4 進階搜尋與 Phase 8A 核心事件均已正式上線、確認可量測的日期，之後每 30 天檢查一次。

| 指標 | 基準 | 第 30 天 | 第 60 天 | 第 90 天 | 最近一次檢查 |
| --- | ---: | ---: | ---: | ---: | --- |
| 日本活躍使用者 | 152 | 300 | 600 | **1,000** | 待填 |
| 日本造訪次數 | 501 | 900 | 1,800 | **3,500** | 待填 |
| Google 曝光 | 6,235 | 8,000 | 15,000 | **25,000** | 待填 |
| Google 點擊 | 167 | 320 | 675 | **1,250** | 待填 |
| 搜尋 CTR | 2.68% | 4% | 4.5% | **5%** | 待填 |
| GA4 互動率 | 56.69% | 57% | 60% | **62%** | 待填 |

## PR 順序與交付檢查

建議按進度總覽中的分支拆成獨立 PR；Phase 4 與 Phase 8A 可同步開發。每支 PR 須記錄：

- [ ] 已盤點相關既有功能與資料，說明重用或新增的理由。
- [ ] 有對應的有效測試；繁中、英文、日文文案與互動檢查完成。
- [ ] 前端建置通過；涉及後端時補後端測試。
- [ ] 手機版主要操作流程檢查完成，記錄測試尺寸與限制。
- [ ] 涉及 SEO、分析或分享時，記錄正式環境驗證方式及部署後結果。
- [ ] 合併後更新本檔狀態、PR 連結與 KPI 檢查日期。

**下一步：** 一到兩週後回 Search Console 追蹤 Phase 5 的索引狀態。Phase 4 從現有功能與後端資料盤點開始，列出可直接沿用的欄位與 API，再確定進階搜尋的介面與查詢方案。
