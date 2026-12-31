# GA4 核心功能事件（Phase 8A、8B、9-QA 與 Mobile M1-1）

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

`page_view` 仍由 `src/router/index.js` 送出，僅為三種已知介面語言加上 `site_locale`。它不經過 `trackEvent`，未同意時由 Consent Mode v2 以無 Cookie 訊號處理，本次保留這項行為。建構器、隊伍總覽、對戰、我的隊伍及隊伍列表／詳情的瀏覽事件會移除查詢字串與片段，詳情網址統一為語言下的 `/teams`，隱去分享碼與標題。圖鑑清單、傷害計算、速度比較也會在送出瀏覽事件時移除搜尋文字、計算內容、陣容及片段。分享頁只保留與該頁相符的 7B 來源、媒介、活動三項組合。

## Mobile M1-1

所有下列事件使用 `trackEvent`。只在同意分析後記錄當下可見或新發生的操作。撤回時清除曝光紀錄，忽略先前尚未完成的查詢及系統提示結果。六個事件的頁面一律為來源網域根路徑、空白來源頁、固定標題 `PWA`，不傳安裝物件、錯誤原文或網址參數。

| 事件 | 計數條件 | 事件參數 |
| --- | --- | --- |
| `pwa_install_view` | 前景分頁內按鈕至少一半進入視窗。每個入口每個分析工作階段一次。沒有 IntersectionObserver 時不推估曝光 | `install_entry` |
| `pwa_install_click` | 點擊可用的安裝按鈕。系統提示處理中忽略重複點按 | `install_entry` |
| `pwa_guide_view` | 安裝說明從關閉變為開啟，包括無系統提示或呼叫失敗。切換平台教學不重計 | `install_entry` |
| `pwa_prompt_result` | 系統提示回傳選擇或拋錯。單純閱讀安裝說明不送 | `install_entry`、`prompt_result` 為 `accepted`、`dismissed` 或 `error` |
| `pwa_installed` | 瀏覽器觸發 `appinstalled`，每文件最多一次。未提供此訊號的平台留空，接受提示不等於安裝完成 | `install_entry`，無法歸因時為 `unknown` |
| `pwa_launch` | 新文件啟動時已有分析同意，顯示模式為獨立視窗且導覽類型為 `navigate`。首次路由就緒後一次。重整、歷史返回、站內換頁及回到前景不重送 | 無額外參數 |

- `install_entry` 分為 `home`（首頁）、`footer`（頁尾）、`more`（手機更多）、`guide`（說明內可用的系統安裝按鈕）。GA4 讀取工作階段編號有延遲，快速點按可能先收到點擊。按相同工作階段與入口對照，不要求曝光先抵達。
- `display_mode` 由程式自動加入上述六事件及 `advice_view`、`damage_calculate`、`tactic_run`、`battle_settled`。獨立視窗、minimal-ui 或 iOS standalone 記為 `standalone`，其餘記為 `browser`。搭配既有 `site_locale` 和 GA4 裝置分類。顯示模式不代表是否已安裝，啟動事件也無法區分主畫面圖示和其他開啟獨立視窗的方式。
- 沿用 [工作階段讀取](../src/utils/builderSession.js)。[曝光去重](../src/utils/installSession.js) 以 `poke-install-views` 在本機保留工作階段編號、入口代碼和時間。支援 Web Locks 時序列化跨分頁寫入。未取得編號時採分頁儲存，閒置 30 分鐘重算，無法寫入時只用記憶體。跨裝置及分離的瀏覽器儲存空間不合併。
- 同分頁重整後，標籤恢復時會合併仍有效的暫存曝光。傷害計算等延遲事件只在操作及送出時皆有同意且期間未撤回才送出，重新同意不補送。
- 正式報表需將 `install_entry`、`prompt_result`、`display_mode` 設為事件範圍自訂維度。以排除除錯的資料分平台計算，首次有效選出後七日回訪沿用 8B-2，按首次選出時的模式分組。

### 真機量測與驗收

1. 使用測試 API 與獨立的測試資料。執行 `npm run dev:impact`，開啟 `http://127.0.0.1:5211/ja/team-builder?mobile_qa=1`。Android 可依 PLAN 9-QA 使用 USB 轉發，iPhone 使用可連到同一測試站的開發環境。分別測試 ja、zh-TW、en。此站使用固定工作階段的模擬標籤，事件只顯示在本機。每組新樣本用全新測試環境或重設測試工作階段，勿清除玩家資料。
2. 在建構器載入完成後點右上角「M1 ▶」開始，完成後再點一次，讀取點擊數及經過秒數。不含計時器本身、捲動或文字輸入。僅計瀏覽器產生的 click，記錄誤觸或原生控制項造成的差異。數字只留在本頁，重整前抄錄。冷啟與快取效能另用 [9-QA 量測頁](../scripts/team-generation-benchmark.html)。
3. A 從空隊雙打開啟雨隊，捲到開局說明，確認 `opening_view`。B 從已有風妖精的雙打草稿開始，補隊、確認並套用，從隊伍選單進入選出建議，加入兩名熱門對手，確認首發及後排，採用建議並將測試勝負存入本機。核對 `team_complete`、`advice_view`（advisor / applied）及一次 `battle_settled`。每次記錄機型、系統、瀏覽器、語系、快取狀態、秒數、點按數、失敗步驟及重試。
4. 在有真實 Google 標籤的測試建置用 `?ga_debug=1` 驗證。拒絕分析時檢查沒有六個 PWA 事件，同意後重新操作。依序檢查曝光、點擊、說明或系統提示，支援時再核對安裝完成。獨立視窗須保有偵錯設定才可在 DebugView 驗證冷啟，切回前景與重整不可重送。結束以 `?ga_debug=0` 關閉。勿把測試勝負寫入正式帳號。

## 事件表

| 事件 | 觸發時機 | 參數 | 位置 |
| --- | --- | --- | --- |
| `pokemon_search` | 名稱搜尋框有文字，停止輸入 1 秒且結果算完。同一字串不重複。 | `search_location`（`pokedex`／`global`）、`query_length`、`query_script`（`kana`／`han`／`latin`／`other`）、`result_count` | `PokemonListPage.vue`、`GlobalSearch.vue` |
| `advanced_filter_apply` | 名稱以外的條件（屬性、第二屬性、招式、特性、種族值、Mega、排序）有任一項，停止變動 1 秒且結果算完。同一組條件不重複；全部清除後再套用會再送。 | `filter_types`（逗號串接：`type,type2,move,ability,stats,mega,sort`）、`filter_count`、`type`／`type2` 比對到屬性表才送，`move`／`ability` 後端查得到資料才送、`sort`、`result_count`、`apply_source`（`url`＝進頁時網址已帶條件，`ui`＝頁面上操作） | `PokemonListPage.vue` |
| `pokemon_detail_view` | 詳情頁資料載入成功（名冊裡有這隻）。同頁切換寶可夢會再送。 | `pokemon`（apiName）、`is_mega`、`tab` | `PokemonDetailPage.vue` |
| `damage_calculate` | 傷害結果出現，且「攻擊方＋防禦方＋招式」組合維持 1.5 秒。同一組合調整努力值、道具、場地不重複送。 | `attacker`、`defender`、`move`（代碼）、`battle_format`（`singles`／`doubles`）、`is_immune`、`calc_source`（進入計算機的方式，依網址判斷：`direct`／`handoff`＝其他工具帶入攻擊方或防禦方／`share_link`＝計算分享連結） | `DamageCalcPage.vue` |
| `speed_compare` | 我方與對手各至少一隻有速度資料，陣容維持 1.5 秒。同一陣容不重複。 | `ally_count`、`foe_count`、`sort_metric` | `SpeedComparePage.vue` |
| `starter_open` | 開啟範例並開始載入，每次重試再記。已套用後重看教學不記。 | `battle_format`（僅 `doubles`） | `StarterTeamCards.vue` |
| `starter_preview` | 實際顯示已驗證的教學卡。切換到另一可用範例時再送。試算返回、失效卡及已套用後重看均不重送。 | `battle_format`（僅 `doubles`）、`source`（`rain`／`tailwind`／`trick-room`） | `StarterTeamCards.vue` |
| `starter_apply` | 重新查核後，玩家確認使用範例且成功寫入建構器。 | 同 `starter_preview` | `TeamBuilder.vue` |
| `starter_undo` | 成功整批復原該範例。若已有編輯、復原失敗，不送。 | 同 `starter_preview` | `TeamBuilder.vue` |
| `team_create` | 組隊建構器的隊伍從 0 隻變成至少 1 隻。進站時從 localStorage 還原的隊伍不算。 | `method`（`manual`／`starter`／`showdown_import`／`shared_team`／`local_team`（從這台裝置的隊伍開啟）／`saved_set`（從育成論加入）／`screenshot`（從截圖讀取）） | `useTeamStore.js` |
| `team_save` | 隊伍成功儲存：分享視窗送出成功（`create`）、隊伍頁編輯儲存成功（`update`）、未登入時存到這台裝置（`local`）、我的隊伍頁把本機隊伍上傳到帳號（`upload_local`）。建構器的本機自動儲存不算。 | `method`、`member_count`、`battle_format`、`visibility`（`public`／`private`）、`has_rental_code` | `ShareTeamModal.vue`、`TeamDetailPage.vue`、`MyTeamsPage.vue` |
| `team_share` | 複製分享連結（`copy_link`）、代碼（`copy_code`）、匯出 Showdown 文字（`showdown_text`）、舊總覽圖片（`image`）、卡片（`share_card`）、要求開啟 X 投稿畫面（`x`）、系統分享連結（`native`）。複製失敗與取消面板不送 | `method`、`member_count`（0～6），僅 `share_card` 帶 `delivery` | `ShareCardModal.vue`、`ShareActions.vue`、`TeamDetailPage.vue`、`TeamOverview.vue` |
| `content_share` | 分享隊伍以外的內容：複製連結成功（`copy_link`）、開啟 X 投稿畫面（`x`）、系統分享面板送出（`native`）。 | `content_type`（`damage_calc`／`speed_compare`／`pokemon_search`）、`method` | `DamageCalcPage.vue`、`PokemonListPage.vue`、`SpeedComparePage.vue`（經 `ShareActions.vue`） |
| `guide_tool_click` | 點擊攻略內相關工具或寶可夢詳情連結。排除攻略互連與外站來源。 | `guide_slug`、`tool` 限[固定代碼](../src/constants/guides.js)。頁面網址只保留語系和文章，清空參照頁。 | `GuidePage.vue` |
| `guide_read` | 攻略文章停留 15 秒。換文章或離開重新計時。（「開啟」由 `page_view` 記錄。） | `guide_slug` | `GuidePage.vue` |
| `language_switch` | 使用者從語言選單換成另一種語言。 | `from_locale`、`to_locale` | `App.vue` |

已知取捨：

- `team_create` 以「空隊 → 有成員」判定，所以清空隊伍後按復原也會算一次。
- `team_save` 的 `create` 來自「分享隊伍」視窗；目前站上把隊伍存到帳號的唯一入口就是這個視窗，設為不公開時只從公開列表隱藏，知道連結的人仍能查看。
- 傷害計算頁的「複製計算連結」不算 `team_share`，由 `content_share`（`content_type=damage_calc`）記錄。
- `method=x` 在要求開啟 X 的投稿畫面時送出，無法得知視窗是否被攔截或使用者是否發文。

### Phase 6 攻略導流

同意分析後，按 `guide_slug`、`tool` 及 `site_locale` 分組。雨天預覽與轟擂金剛猩核心分別為 `rain_preview` 和 `rillaboom_core`。點擊只表示操作意圖。以同一匿名工作階段的後續 `starter_preview`（`source=rain`）、`builder_enter`、`team_complete`、`advice_view` 或相應工具事件核對使用情況。建構器同次首次進入會去重，既有草稿、重複成員或滿隊可能無新增事件。查看不足 15 秒也能點擊，不能將 `guide_read` 當成全部讀者。匯出資料須排除除錯流量，僅彙總，不保留網址參數或個別使用者明細。

## Phase 8 全站成長報表

[固定報表與取數說明](growth.md)涵蓋全站、日本地區、介面語言、自然搜尋、新舊訪客及十個核心事件。首份本機報表另列第 7 天前後比較。站內搜尋後建立第一名成員的漏斗使用 `team_create`，下方組隊入口報表使用 `builder_enter`，兩者分開追蹤。

## Phase 8B 與 9-QA 組隊事件

下表均帶 `battle_format`（`singles` 或 `doubles`），另有共通的語言與除錯旗標。事件名稱、欄位和值都經白名單檢查。組隊進度事件不帶組成、對手、招式配置、對局結果、原始耗時、文字、截圖、帳號或分享碼。組隊事件覆寫自動網址、標題及參照頁，避免帶入私有參數。正式驗收還要核對 GA4 自動收集與加強型評估設定。

| 事件 | 成立條件 | 其他參數 |
| --- | --- | --- |
| `builder_enter` | 建構器還原後、處理網址加入成員前，同一分析工作階段首次進入時送一次。若在頁內才同意，依同意當下的隊伍分組 | `initial_group` 為 `empty`（0）、`partial`（1～5）、`full`（6） |
| `team_complete` | 實際草稿首次從未完成變為通過完整六人驗證。排除已完整的舊存檔、純預覽及檢查期間已撤銷的變更 | `initial_group`、`source` 為 `manual`、`import`（截圖、Showdown 或公開隊伍）、`starter`、`generated`，依完成時操作分類 |
| `advice_view` | 已顯示有效的單打三選一首發或雙打四選二首發。合法性含重複道具、物種及 Mega 限制 | `source` 為 `starter`、`generated`、`advisor`。有進入紀錄才帶 `initial_group`。`status` 為 `preview`、`applied`（完成後同賽制同六格）、`other`（其他或無法確認） |
| `tactic_run` | 範例實際產生練習選出，或雙打推演開啟回合結果。排除重播 | `action` 為 `practice`、`simulate` |
| `battle_settled` | 待結算實戰成功存為勝或負。暫存、修改既有勝負、儲存失敗及模擬不送 | 無 |
| `team_gen_start` | 玩家啟動一次補隊搜尋。指定對手、試改及套用複驗不另開搜尋 | `member_count` 為 0～5 的整數 |
| `team_gen_result` | 每次搜尋結束最多一次。從啟動至可預覽，包含讀取資料。離開或取消未完成搜尋歸為取消 | `result_count` 為 0～3。`status` 為 `success`、`partial`、`no_solution`、`invalid`、`data`、`cancelled`。`duration_bucket` 為 `lt1s`、`1to3s`、`3to5s`、`gt5s`，3 秒歸第三組，5 秒仍屬第三組 |
| `team_gen_apply`、`team_gen_undo` | 成功套用或整批復原後才送。預覽內的改善採用及撤銷不算 | 無 |
| `team_gen_advice` | 目前選定方案的合法選出已呈現。切案或重新計算可再送，單純換語言不重送 | `source` 為 `roles`、`popular`、`reference`、`specified` |
| `opening_view` | 前景分頁內，範例前三回合標題、自動組隊首回合標題或角色開局文字至少一半進入可視範圍。每次掛載的同一方案只記一次 | `source` 為 `starter` 或 `generated` |
| `builder_issue` | 範例全部不可用、套用前複驗失敗、寫入或復原失敗。搜尋結果另見 `team_gen_result` | `source` 為 `starter` 或 `generated`，`action` 為 `load`、`recheck`、`apply` 或 `undo`，`status` 為 `unavailable`、`data`、`stale` 或 `save` |

### 去重、歸因與驗收

- 同意後透過 [Google tag 的 get 指令](https://developers.google.com/tag-platform/gtagjs/reference#get) 讀取 `session_id`，用於本機區分工作階段，不另加到任何自訂事件。建構器進入、閒置 30 分鐘後再次編輯及選出頁顯示結果時重查。相同來源的分頁共用 `localStorage` 中一筆 `poke-builder-journey`，只記工作階段編號、記錄時間、首次分組與是否已完成。新工作階段進入時覆蓋，撤回同意時清除。
- 初次查詢超過 1 秒或沒有可用編號時，改用 `sessionStorage` 依分頁去重，閒置 30 分鐘後失效。已有近期工作階段時沿用該次紀錄。瀏覽器阻擋同意狀態的儲存時不送事件。跨分頁同時首次進入或 tag 延遲可能造成重複，報表仍須取同一工作階段第一筆。
- 同隊比對只在記憶體進行。重整後無法證實同隊，列入 `other`。空隊首次體驗限同次依序出現 `builder_enter(empty)`、`team_complete`、`advice_view(applied)`。不以預覽、第一隻或儲存代替完成。採用率分入口統計，排除已復原的套用。推演與實戰回訪分列。
- 先關閉兩個入口，於測試環境用不同工作階段分別還原 0、1、5、6 隻。對照手動、匯入、重整、缺資料、重複修改及撤回同意。開啟測試入口後，以相同步驟驗證範例與自動組隊，再測取消、無解、預覽返回、套用、復原、另隊選出、推演、實戰暫存及結算。
- 在 DebugView 與網路請求核對順序、去重和網址去識別。正式站先取得舊流程基準，依開放日於第 7、28 天檢查。日本地區與日文介面分列，記錄樣本數及跨季差異。

### 8B-1 舊流程重現方式

在前端目錄執行 `npm run dev:baseline`，開啟 `http://127.0.0.1:5210/ja/team-builder?starter=1`。使用一般開發站的資料 API，若使用預設代理須先啟動本機後端。[測試伺服器](../scripts/builder-baseline.mjs) 強制關閉兩個新入口，用本機面板取代 Google tag，固定模擬工作階段並顯示最近八筆組隊事件。面板重整後清空，同意與組隊草稿沿用該測試來源的本機資料。此工具不進正式包。

| 操作 | 預期 |
| --- | --- |
| 未選擇或拒絕同意，進入建構器並編輯 | 無組隊事件，沒有範例及自動入口 |
| 空隊時在頁內同意，預覽完整 Showdown | 一筆 `builder_enter empty`，預覽階段沒有完成事件 |
| 確認合法匯入，再經站內連結進選出推薦 | 一筆 `team_complete empty import`，尚未指定對手時無選出事件 |
| 指定對手並等候選出顯示 | 一筆 `advice_view empty advisor applied`。另一隊或賽制不符時為 `other` |
| 返回建構器或重整 | 同一工作階段不重送進入及完成事件 |
| 撤回同意，調整為五隻後重新同意。匯入六隻共 23 招，最後手動補一招 | `builder_enter partial`，補齊前不計完成。補齊後一筆 `team_complete partial manual` |
| 新工作階段還原完整六人 | 只有 `builder_enter full`。完整到完整的調整不算新完成 |

### 8B-1 正式基準與取數

1. 保持 `VITE_STARTER_TEAMS=off` 和 `VITE_TEAM_GENERATION=off`。部署舊流程事件後以 `?ga_debug=1` 對照上表、DebugView 與實際請求。確認同意拒絕、分組、語言、去重、欄位和網址。以驗證後第一個完整報表日為觀察起點，不回填驗證前日期。
2. 若已有 [GA4 每日匯出](https://support.google.com/analytics/answer/7029846)，可用 [builder-baseline.sql](../scripts/builder-baseline.sql)。將 `PROJECT.analytics_PROPERTY` 換成實際專案及匯出資料集，指定 DATE 型別的 `start_date` 和 `end_date`，按資源時區含首尾兩日。優先取新入口開放前 28 個完整日，若較短則列實際天數。查詢只讀期間內每日表，跨出日期範圍的轉換不計。遲到資料可能改變最近幾天的結果，待日表穩定後重查。
3. 查詢僅納入同意分析、可辨識工作階段且非除錯的事件，以匯出資料的匿名使用者及工作階段組合去重，依事件時間與批次順序取首次進入、首次合法完成、同賽制的後續 `applied`。時間順序無法分辨的事件不算後續轉換。僅輸出彙總，不匯出個別紀錄。
4. 空隊看 `users_completed_and_viewed / users_entered`，另列 `users_completed_manually`。部分隊伍看 `sessions_completed / sessions_entered`，滿隊作對照。匿名使用者依匯出資料去重，無法跨裝置合併。另查 `import_without_advice`、`duplicate_entries`、`excluded_phase9_sessions`。後者非零時先查開關及曝光日期。無樣本留空，不能當作 0%。
5. 沒有每日匯出時，以 GA4 探索報表按首次分組篩選，空隊使用人數、部分隊伍使用工作階段數，核對同次事件順序。若尚無自訂維度或不能確認同次轉換，標為資料不足。不可用事件總次數、`team_create` 或 `team_save` 推算完成率。

### 8B-2 回訪與成效

在前端目錄執行 `npm run dev:impact`，開啟 `http://127.0.0.1:5211/ja/team-builder`。這個本機模式沿用基準測試的 API 設定和模擬 Google tag，兩入口都開放。確認面板為 `Local impact · GA4 off`。同意後用空隊試玩範例，再用 1～5 隻核心產生方案。每條流程都檢查開始、可用結果、有效選出、開局進入畫面、套用及復原。若要分別驗證首次完成，請使用不同瀏覽器工作階段並清除該測試站的組隊進度紀錄，模擬編號固定為 1。

查看[成效報表操作與指標定義](builder-impact.md)以產生各入口的第 7、28 天查詢。開局曝光只能表示有機會讀到文字。缺少 `IntersectionObserver` 支援時略過，不以選出曝光推估。

## 分享連結的來源參數（Phase 7B）

分享出去的網址由 `src/utils/share.js` 的 `withShareSource` 加上三個固定參數，GA4 會自動記為流量來源，不需要另外設定：

| 分享方式 | `utm_source` | `utm_medium` | `utm_campaign` |
| --- | --- | --- | --- |
| X 投稿 | `x` | `social` | `share_<內容類型>` |
| 複製連結 | `copy_link` | `share` | `share_<內容類型>` |
| 系統分享面板 | `native_share` | `share` | `share_<內容類型>` |

內容類型是 `team`、`damage_calc`、`speed_compare`、`pokemon_search`。參數只有這些固定代碼，不含隊伍名稱、代碼或使用者輸入的內容。
在 GA4 看分享帶來的流量：報表 → 獲客 → 流量開發，維度選「工作階段來源／媒介」或「工作階段廣告活動」，篩選 `share_`。

### 分享卡片與連結的驗收

保留既有 `method=share_card` 以便前後對照。新版只在卡片事件加上 `delivery`。舊版缺值的事件無法回推操作方式。

| `delivery` | 紀錄時機 |
| --- | --- |
| `download` | 觸發 PNG 下載且未拋出錯誤，無法確認檔案是否寫入裝置 |
| `native_file` | 系統接受純圖片分享請求 |
| `native_link` | 玩家勾選附加公開隊伍連結，系統接受圖片與連結的組合 |

1. 在 `npm run dev:impact` 的本機面板檢查三種結果。未同意、取消、權限錯誤、手動長按另存不計入卡片事件。系統分享連結失敗後若備援複製成功，只計 `copy_link`。
2. 公開且未過期的隊伍預設只送 PNG，勾選才加連結。未列出、過期或狀態不明的隊伍不預填名稱與租借代碼，圖片不附連結。未列出隊伍仍可明確複製網址，X 與系統連結分享須先確認可見範圍。網址本身可開啟完整內容。
3. 上線後以測試隊伍在 DebugView 核對 `team_share`、`content_share`、`method`、`delivery`、`site_locale`。確認分享事件網址與來源欄位沒有代碼、隊名、搜尋內容或計算參數。若要在一般報表區分三種方式，將 `delivery` 登記為事件範圍的自訂維度。
4. 分別查看分享事件和工作階段的手動廣告活動。一次分享可能有多位訪客或無人開啟，無法從這兩個總數推算發文率或單次分享轉換率。

## GA4 後台設定（需人工操作）

1. **自訂維度**（管理 → 自訂定義，範圍＝事件）：至少登記 `site_locale`、`search_location`、`query_script`、`filter_types`、`apply_source`、`method`、`battle_format`、`visibility`、`calc_source`、`guide_slug`、`from_locale`、`to_locale`、`pokemon`。組隊另檢查 `initial_group`、`source`、`status`、`action`、`duration_bucket`。數值參數（`result_count`、`query_length`、`filter_count`、`member_count`、`ally_count`、`foe_count`）視需要登記為自訂指標。沒登記的參數只會出現在 DebugView 與 BigQuery。
2. **關鍵事件**：建議把 `team_save` 與 `team_share` 標為關鍵事件（成功儲存、完成分享）。分析時依 `method` 分開看，X 只表示發起投稿，下載只表示瀏覽器收到請求。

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
