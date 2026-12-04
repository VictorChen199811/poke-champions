# Poké Champions 網站審查報告（AdSense 重審前置）

審查日期：2026-09-09
審查範圍：https://victorpoke-champions.com/ 前端所有公開路由（程式碼層面盤點，未修改程式碼前之現況）

---

## 一、頁面分類（全站 20 個公開路由 × 3 語系）

| 分類 | 路由 | 索引現況 |
|---|---|---|
| 首頁 | `/:locale` | 在 sitemap，index |
| 工具頁 | `/types`、`/speed-tiers`、`/speed-compare`、`/damage-calc`、`/team-builder`、`/team-overview`、`/battle-advisor` | 在 sitemap，index |
| Pokémon 詳細頁 | `/pokemon/:apiName`（動態） | 不在 sitemap，index |
| Pokémon 列表 | `/pokemon` | 在 sitemap，index |
| 招式查詢 | `/moves`（VgcMetaPage tab） | 在 sitemap，index |
| 隊伍頁 | `/teams`（探索列表）、`/teams/:shareCode`（動態 UGC）、`/my-teams`（需登入） | 列表在 sitemap；動態頁與 my-teams 不在 sitemap 但**無 noindex** |
| 攻略文章 | `/guide/vgc-basics`、`/guide/ev-training`、`/guide/speed-tiers` | 在 sitemap，index |
| 官方新聞/資料同步頁 | `/news`、`/meta`、`/meta-trends`、`/tournaments`、`/tournaments/:id` | 除動態賽事頁外皆在 sitemap |
| 信任頁 | `/about`、`/privacy`、`/terms` | 在 sitemap，index |
| 管理後台 | `/admin/**` | 不在 sitemap 但**無 noindex** |
| 空結果/404 | 萬用路由轉址回首頁（無獨立 404 頁） | — |

## 二、每頁檢查摘要

**全站已具備（優於預期）：**
- 每頁唯一 title 與 meta description（i18n 三語，router afterEach 動態設定）
- canonical（不含 query string，避免 `?tab=` 重複頁）＋ hreflang ×3 ＋ x-default ＋ OG/Twitter
- `robots.txt` 正常、`sitemap.xml` 60 筆、`ads.txt` 存在
- 頁尾全站顯示非官方免責聲明（含 Nintendo／The Pokémon Company 歸屬）
- Privacy 涵蓋 AdSense／Cookie／Analytics；Terms 涵蓋智財與免責；皆有最後更新日期
- News 頁僅顯示標題＋短摘要（≤220 字）＋原文外連，**非全文轉載**
- 已有更新紀錄（changelog，29 個版本，鈴鐺入口）

**主要缺口：**

| 頁面 | 缺口 |
|---|---|
| 首頁 | 頁面本體無非官方聲明（僅靠 footer）；介紹文字偏行銷式 |
| PokemonListPage | 純列表 UI，無任何說明文字、資料來源、更新日期 |
| TeamBuilder / TeamOverview | 純工具介面，無用途說明、無 EV 規則說明區塊 |
| SpeedComparePage | 僅一行公式註記，無完整說明 |
| DamageCalc / SpeedTiers / Types | 有 explainer 但缺「資料來源／規則版本／最後更新／回報方式」 |
| BattleAdvisorPage | 有免責但無演算邏輯說明 |
| PokemonDetailPage | 資料豐富但全為模板產生，無分析性內容（速度線、配置解讀） |
| guides ×3 | 每篇僅 3 章 ~800 字，無實例、無操作步驟、無資料來源、無更新日期 |
| About | 缺資料驗證方式說明；聯絡方式僅 GitHub/Email 連結，無回報流程說明 |
| 全站 | 無 Credits／Data Sources 頁、無 Editorial Policy、無 Contact 獨立入口 |

## 三、風險分級

### 高風險（AdSense「低價值內容」主因）
1. **攻略內容量不足**：僅 3 篇短文，全站絕大多數頁面為工具與資料表，缺乏原創文字內容。
2. **純模板頁直接可索引**：PokemonListPage、TeamBuilder、TeamList 無說明文字。
3. **UGC 動態頁（`/teams/:shareCode`）無 noindex**：空隊伍或失效隊伍頁可能被索引成大量薄內容頁。

### 中風險
4. `/my-teams`（登入後才有內容，未登入被轉址）與 `/admin/**` 無 noindex。
5. 工具頁缺「資料來源／規則版本／最後更新／回報管道」透明度區塊。
6. Pokémon 詳細頁全為模板資料，無差異化分析。
7. CSR（客戶端渲染）網站：meta 與內容都靠 JS 產生，Google 可渲染但索引較慢、較不穩定（結構性限制，短期不改架構）。
8. 23 條 meta description 偏短（多在 16–40 字）。

### 可保留索引
- 首頁、所有工具頁（補說明後）、`/pokemon`、`/pokemon/:apiName`（資料量足）、`/moves`、`/meta`、`/meta-trends`、`/news`、`/tournaments`、`/tournaments/:id`（有實質賽事資料）、`/teams` 列表、guides、about/privacy/terms。

### 建議 noindex
- `/teams/:shareCode`（UGC 薄內容、可能失效）
- `/my-teams`（需登入）
- `/admin/**`（後台）

## 四、版權與資料來源風險

| 項目 | 現況 | 風險 |
|---|---|---|
| 非官方聲明 | footer＋about＋terms 皆有 | 低；建議首頁本體也加 |
| 官方新聞 | 僅摘要＋外連，非全文 | 低；建議加「請以原文為準」註記 |
| 寶可夢圖片 | PokeAPI 官方圖 | 低-中；**無 Credits 頁逐項列出來源與授權**（本次補） |
| Limitless 賽事資料 | API 取得，頁面有註腳 | 低；建議 Credits 頁明列 |
| PokeAPI 資料 | About 有提及 | 低；建議 Credits 頁明列授權條款 |
| Showdown 匯出格式 | 僅格式相容，非其資料 | 低；建議 Credits 說明 |
| 官方 Logo | 未使用官方 Logo，自製寶貝球樣式 | 低 |

## 五、最優先處理的 10 個問題

1. 新增 Credits／資料來源與版權頁（含各資料來源、授權、官方商標歸屬）。
2. `/teams/:shareCode`、`/my-teams`、`/admin/**` 加 noindex。
3. 攻略文章從 3 篇擴充至 10 篇，每篇含實例、步驟、資料來源、更新日期。
4. 既有 3 篇文章補「實例／資料來源／最後更新」。
5. 工具頁統一加「用途／計算方式／範例／資料與更新」說明區塊（8 個工具頁）。
6. TeamBuilder、TeamOverview、PokemonList 補頁面說明（脫離純模板）。
7. About 補「資料驗證方式」「編輯方針」「錯誤回報流程」。
8. 首頁本體加非官方聲明與更完整的網站介紹。
9. Pokémon 詳細頁加速度線參考區塊（資料驅動，非捏造分析）。
10. sitemap 補新頁面（credits＋新文章），部署後重送 Search Console。
