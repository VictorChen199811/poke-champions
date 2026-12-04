# Poké Champions 網站優化執行報告（AdSense 重審前置）

執行日期：2026-09-09
前置審查報告：見 `adsense-audit-report.md`
狀態：**全部修改僅在本機，尚未部署、尚未提交 git**，等待網站管理者確認。

---

## 1. 已完成的修改

### 內容
- 新增 7 篇繁中攻略文章（含實例、操作步驟、資料來源、最後更新日期、相關工具內部連結），並完整翻譯為英文與日文：
  - 新手組隊完整指南（`/guide/team-building`）
  - 雙打隊伍的速度控制實例（`/guide/speed-control-doubles`）
  - EV、性格與道具對傷害的影響（`/guide/damage-factors`）
  - 如何分析隊伍弱點與攻擊覆蓋（`/guide/team-analysis`）
  - 如何閱讀環境統計與趨勢資料（`/guide/meta-reading`）
  - 如何將隊伍匯出至 Pokémon Showdown（`/guide/showdown-export`）
  - 新手常見組隊錯誤（`/guide/common-mistakes`）
- 既有 3 篇文章（vgc-basics、ev-training、speed-tiers）補上最後更新日期、資料來源與相關工具連結。
- 文章頁（GuidePage）升級：支援步驟清單、實例區塊、資料來源、更新日期、相關連結，且每篇文章有獨立的 `<title>` 與 meta description。
- 8 個工具頁（傷害計算、速度線、速度比較、屬性相剋、隊伍建立器、隊伍總覽、選出推薦、圖鑑列表）統一加入「工具用途／計算方式與規則／實際範例／資料來源與更新」四區塊說明面板（`ToolInfoPanel.vue`），三語齊備。
- Pokémon 詳細頁新增「速度線參考」區塊（以種族速度套用公開公式計算，資料驅動、非捏造分析），並內連速度線頁。
- 首頁新增網站介紹段落與頁內非官方聲明。

### 信任與透明度
- 新增「資料來源與版權」頁（`/credits`）：商標歸屬聲明、5 個資料來源逐項列出（官方網站、PokeAPI、Limitless、Game8、Pokémon Showdown）含連結與使用方式、編輯方針與資料驗證說明、錯誤回報管道（Email／GitHub）。
- About 頁新增「資料驗證與編輯方針」「聯絡與錯誤回報」兩節。
- 頁尾加入 Credits 連結（與 About、Privacy、Terms 互相連結）。

### SEO 與索引
- `/teams/:shareCode`（UGC 動態頁）與 `/my-teams`（需登入）加上 `noindex,follow`；`/admin/**` 加上 `noindex,nofollow`；其餘頁面明確設回 `index,follow`。
- `sitemap.xml` 從 60 筆增至 84 筆（credits ×3、新文章 7×3），XML 驗證通過。
- canonical 原本已排除 query string（`?tab=` 不會產生重複頁），維持不變。
- `robots.txt`、`ads.txt` 檢查無誤，維持不變。

### 驗證
- `npm run build` 通過、無 linter 錯誤。
- 三語 i18n key 結構一致性驗證通過（`scripts/check_i18n_parity.py`，可重複執行）。
- 文章與工具面板中的 20 個內部連結全部對應到有效路由（無死連結）。
- dev server 實測所有新路由回應正常。

## 2. 尚未完成的項目
- **Regulation M-B 環境趨勢**與**常見隊伍核心與反制方法**兩篇文章未撰寫：內容需引用具體賽事數據與當期環境判斷，為避免捏造數據，建議由管理者提供實際觀察後再撰寫（可用「如何閱讀環境統計」一文暫代教學角色）。
- 瀏覽器視覺驗證未完成（IDE 瀏覽器工具無法使用）：新區塊的桌面／手機排版需人工確認。
- CSR（客戶端渲染）架構未改動：內容仍需 JS 渲染，Google 可索引但較慢；SSR/prerender 屬結構性工程，未納入本次。
- meta description 全面加長未做（現有描述唯一但偏短，屬次要優化）。

## 3. 修改過的頁面
`HomePage`、`AboutPage`（經 i18n）、`GuidePage`、`DamageCalcPage`、`SpeedTiersPage`、`SpeedComparePage`、`TypesPage`、`TeamBuilder`、`TeamOverview`、`BattleAdvisorPage`、`PokemonListPage`、`PokemonDetailPage`、`App.vue`（頁尾）、`router/index.js`、三個 locale 檔（各 +約 1020 行）、`public/sitemap.xml`。
新增檔案：`CreditsPage.vue`、`ToolInfoPanel.vue`、`scripts/check_i18n_parity.py`。

## 4. 新增的文章
見上方第 1 節（7 篇新文章 × 3 語系 = 21 個頁面，加上既有 3 篇補強）。

## 5. 被設定為 noindex 的頁面類型
- 隊伍分享動態頁 `/:locale/teams/:shareCode`（UGC 薄內容、可能失效）
- 我的隊伍 `/:locale/my-teams`（需登入）
- 管理後台 `/admin/**`（noindex,nofollow）

## 6. 發現的版權或資料授權風險
- **官方新聞摘要**：News 頁僅同步標題與 ≤220 字摘要並外連原文，非全文轉載，風險低；Credits 頁已聲明「內容請以官方原文為準」。
- **寶可夢圖片**：使用 PokeAPI 提供的官方繪圖。此為粉絲站常見做法，但圖像著作權仍屬任天堂等權利人，無明確授權條款——這是本站（與所有同類站）的固有風險，已在 Credits 頁誠實揭露歸屬。
- **PokeAPI**：無正式商用授權文件，Credits 頁以「公平使用原則、伺服器端快取」描述，未捏造授權。
- **Limitless／Game8**：僅使用數值資料並註明出處，未轉載文章內容。
- 未使用官方 Logo，非官方聲明現於首頁本體、頁尾、About、Credits、Terms 五處。

## 7. 建議網站管理者人工確認的項目
1. **視覺檢查**（本次無法自動化）：`/zh-TW/credits`、任一新文章頁、各工具頁底部的說明面板、Pokémon 詳細頁速度線參考——桌面與手機各看一次。
2. **內容事實核對**：工具說明面板中的公式描述（尤其傷害計算的變因清單）與遊戲實際行為是否一致；文章中的賽制描述（6 選 3／6 選 4、66/32 點數）。
3. Credits 頁的 Email 與 GitHub 連結是否願意公開（沿用 About 頁既有資訊）。
4. Game8 是否確實仍為資料參考來源；若已不使用，請從 Credits 移除該項。
5. 確認後：commit → 部署（依 `poke-champions-release` skill 流程）→ 依 `adsense-indexing-checklist.md` 重送 sitemap 與逐頁索引。

## 8. 建議何時重新申請 AdSense
部署後**先等 14–28 天**：
1. 部署當天：Search Console 重送 sitemap、逐頁提交 24 個新 URL（見 checklist）。
2. 第 1–2 週：確認新文章與 credits 頁進入「已建立索引」、teams 動態頁逐步退出索引。
3. 第 3–4 週：Coverage 中重要頁面不再出現「已探索，尚未建立索引」、無大量排除異常後，再由管理者人工重送 AdSense 審核。
4. 期間若有自然流量與文章瀏覽紀錄累積，通過機率更高。**不保證審核通過，最終決定權在 Google。**
