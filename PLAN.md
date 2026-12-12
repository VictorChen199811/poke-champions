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
| Phase 4 | 進階寶可夢搜尋 | P0 | 🟡 待審查 | [PR #84](https://github.com/VictorChen199811/poke-champions/pull/84) | 多條件篩選可在手機使用 |
| Phase 8A | GA4 核心事件 | P0，與 Phase 4 同步 | 🟡 開發中（本機驗證完成，未合併；DebugView 待部署後核對） | `feat/analytics-events` | 事件可在 DebugView 核對且不含個資 |
| Phase 5 | 技術 SEO 與索引 | P0 | ✅ 已合併並部署（Core Web Vitals 待追蹤） | [PR #85](https://github.com/VictorChen199811/poke-champions/pull/85) | 主要日文頁可索引，標記與 Sitemap 正確 |
| Phase 6A | 寶可夢詳情頁長尾 SEO | P1 | ⬜ 待開始 | `seo/pokemon-detail` | 詳情頁有資料對應的日文標題與內容 |
| Phase 6B | 日文攻略 | P1 | ⬜ 待開始 | `feat/ja-guides` | 既有文章優化並補足未涵蓋主題 |
| Phase 7A | 隊伍分享卡片 | P1 | ⬜ 待開始 | `feat/team-share-card` | 可下載適合分享到 X 的日文隊伍圖片 |
| Phase 7B | 社群分享 | P1 | ⬜ 待開始 | `feat/social-sharing` | 分享網址、預覽及來源追蹤可用 |
| Phase 7C | 玩家公開隊伍與收藏 | 後續評估 | ⬜ 未排期 | `feat/community-teams` | 需求、管理與資料權限先確認 |
| Phase 8B | 留存分析 | P1 | ⬜ 待開始 | 待定 | 能按語言與來源檢視回訪及功能使用 |

## Phase 4｜進階寶可夢搜尋

預估 3–5 天。先前 Search Console 數據顯示，六組搜尋與編成相關關鍵字有 1,617 次曝光、5 次點擊，故優先改善搜尋體驗。先盤點圖鑑既有名稱、單屬性與 Mega 篩選，確認後端是否已有「招式／特性 → 寶可夢」關聯及種族值欄位。既有能力優先接到同一套詳細搜尋。

**盤點紀錄（2026-12-12）：** 圖鑑已有名稱、單屬性、Mega 篩選及網址還原；`GET /api/roster/pokemon` 包含六項種族值和 `statsSynced`。招式已有 `/moves/{name}/pokemon` 反查；特性僅有寶可夢個別查詢，需補特性反查。進階選項只載入有關聯的名稱；種族值未同步的寶可夢不參與範圍篩選，招式／特性關聯缺值須向使用者提示。圖鑑 canonical 已以路徑產生，不含篩選參數。

### P0 功能

- [ ] 盤點圖鑑前端、名冊 API、招式與特性資料的完整度；記錄缺值、查詢成本及目前反查能力。
- [ ] 複合屬性篩選（タイプ検索）：可選兩個屬性，明確顯示「同時符合」的規則。
- [ ] 招式反查（覚える技から検索）：依可學招式縮小寶可夢清單。
- [ ] 特性反查（特性から検索）：依一般或隱藏特性縮小清單，資料不足時顯示清楚狀態。
- [ ] 種族值範圍篩選（種族値検索）：HP、攻擊、防禦、特攻、特防、速度分別設定範圍。
- [ ] 速度排序（素早さ順）：至少支援升冪、降冪，並定義同速時的穩定次序。
- [ ] 多條件交叉搜尋（詳細検索）：名稱、屬性、招式、特性、種族值可一起使用；重設可一次清除條件。

### P1／P2 功能

- [ ] P1：條件寫入網址，重整、上一頁、分享連結後可還原；搜尋參數須與 Phase 5 的 canonical 策略一致。
- [ ] P1：手機版「絞り込み」面板可操作全部條件，選中狀態與結果數清楚可見。
- [ ] P2：常用搜尋條件收藏；先確定儲存位置、跨裝置需求與清除方式。

**完成條件：** 常見日文搜尋情境（名稱／雙屬性／招式／特性／速度）有正確結果；交叉條件、空結果與資料載入失敗有明確回饋；繁中、英文、日文文字及手機操作均驗證。不要把使用者自由輸入傳到分析事件。

## Phase 8A｜GA4 核心功能事件

與 Phase 4 同步進行，避免進階搜尋上線後無法衡量使用情況。先盤點現有 GA4 初始化、同意狀態與事件封裝；只在適當同意狀態下送出事件。

- [ ] 建立共用事件函式與事件名稱、參數表；事件不得包含姓名、隊伍私密內容或未處理的自由輸入。
- [ ] 搜尋：`pokemon_search`、`advanced_filter_apply`、`pokemon_detail_view`。
- [ ] 工具：`damage_calculate`、`speed_compare`。
- [ ] 隊伍：`team_create`、`team_save`、`team_share`。
- [ ] 內容與語言：`guide_read`、`language_switch`。
- [ ] 用 GA4 DebugView 核對觸發時機、重複事件、語言與來源參數；將成功儲存及完成分享評估為關鍵事件。

**完成條件：** 每個事件的觸發時機和參數有文件可查，未同意分析時不送出；DebugView 可重現核心流程，且不傳個資。

**實作紀錄（`feat/analytics-events`）：** 事件表、觸發時機、GA4 後台設定與 DebugView 核對步驟在 `poke-champions-frontend/docs/analytics-events.md`；共用函式為 `src/utils/analytics.js`（未同意不送、參數白名單、字串只收代碼格式）。本機以攔截 `gtag` 的方式核對過全部十個事件（含登入後的 `team_save` 建立／更新、`team_share` 複製連結／Showdown 文字，以及圖鑑與全站搜尋兩處的 `pokemon_search`）與未同意不送；`team_share` 的 `copy_code`、`image` 兩種方式未實測。自訂維度登記、關鍵事件設定與 DebugView 核對要在部署後於 GA4 後台進行。

## Phase 5｜技術 SEO 與索引

預估 3–5 天。優先檢查 `/ja`、`/ja/pokemon`、`/ja/team-builder`、`/ja/damage-calc`、`/ja/speed-tiers`、`/ja/types`。

- [x] 比對爬蟲取得的原始 HTML、JavaScript 執行後內容與 Google 實際索引／搜尋摘要。
- [x] 評估並實作主要頁面的預渲染；確認建置與部署環境都能產生相同結果。
- [x] 驗證 canonical、`hreflang`、`x-default` 與三語互指。
- [x] 驗證正式環境 Sitemap，尤其寶可夢詳情頁；記錄頁數及缺漏原因。
- [x] 為適合的頁面加入與可見內容一致的 JSON-LD。
- [x] 優化日文麵包屑導覽，保持可點擊且符合頁面層級。
- [ ] 檢查手機版 Core Web Vitals，先修影響最大的資源與版面位移。
- [x] 定義篩選網址的索引策略，避免搜尋參數形成重複頁面。

**完成條件：** 六個優先頁面的原始 HTML、預渲染、canonical、`hreflang`、結構化資料與 Sitemap 有可重複的檢查結果；正式環境與本機結果分開記錄。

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

- [ ] 依實際資料產生日文標題與摘要，例如「ガブリアスの種族値・弱点・覚える技｜ポケモンチャンピオンズ」。
- [ ] 盤點並補強種族值與排名、屬性弱點及抗性、可學招式、特性說明、速度實數值。
- [ ] 提供傷害計算、加入隊伍與相關寶可夢比較的有效入口。
- [ ] 驗證資料缺漏時不產生誤導內容，並核對個別頁面的索引與內部連結。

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
