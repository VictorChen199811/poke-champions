# AdSense 索引提交流程

請在每次新增內容頁後，依序完成以下步驟。

## 1) 驗證 sitemap 已上線

- 檢查：`https://victorpoke-champions.com/sitemap.xml`
- 目前應包含 84 筆 URL（2026-09-09 新增 24 筆）：
  - `/credits`（資料來源與版權）
  - `/guide/team-building`
  - `/guide/speed-control-doubles`
  - `/guide/damage-factors`
  - `/guide/team-analysis`
  - `/guide/meta-reading`
  - `/guide/showdown-export`
  - `/guide/common-mistakes`
  - （以上各 `zh-TW` / `en` / `ja` 三筆）

## 2) Search Console 逐頁要求建立索引

優先在 URL Inspection 逐筆送出（共 24 筆，先送 zh-TW 再送 en/ja）：

- `https://victorpoke-champions.com/{locale}/credits`
- `https://victorpoke-champions.com/{locale}/guide/team-building`
- `https://victorpoke-champions.com/{locale}/guide/speed-control-doubles`
- `https://victorpoke-champions.com/{locale}/guide/damage-factors`
- `https://victorpoke-champions.com/{locale}/guide/team-analysis`
- `https://victorpoke-champions.com/{locale}/guide/meta-reading`
- `https://victorpoke-champions.com/{locale}/guide/showdown-export`
- `https://victorpoke-champions.com/{locale}/guide/common-mistakes`

（`{locale}` = `zh-TW`、`en`、`ja`）

另外重新提交 sitemap.xml，並確認既有工具頁（damage-calc、speed-tiers、team-builder 等）因新增說明區塊，可一併要求重新檢索。

## 3) noindex 生效確認

部署後用 URL Inspection 確認以下頁面顯示「已排除（noindex）」：

- `https://victorpoke-champions.com/zh-TW/teams/<任一分享碼>`
- `https://victorpoke-champions.com/zh-TW/my-teams`
- `https://victorpoke-champions.com/admin/login`

## 4) 觀測後再送審

在 Search Console Coverage 觀測 14~28 天，確認：

- 新文章頁與 credits 頁進入「已建立索引」
- 重要頁不在「已探索，尚未建立索引」
- teams 動態頁逐步從索引中移除

之後再重送 AdSense（由網站管理者人工執行）。
