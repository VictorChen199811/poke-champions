# AdSense 索引提交流程

請在每次新增內容頁後，依序完成以下步驟。

## 1) 驗證 sitemap 已上線

- 檢查：`https://victorpoke-champions.com/sitemap.xml`
- 確認包含以下新頁（`zh-TW` / `en` / `ja`）：
  - `/guide/vgc-basics`
  - `/guide/ev-training`
  - `/guide/speed-tiers`
  - `/terms`

## 2) Search Console 逐頁要求建立索引

請在 URL Inspection 逐筆送出（共 12 筆）：

- `https://victorpoke-champions.com/zh-TW/guide/vgc-basics`
- `https://victorpoke-champions.com/en/guide/vgc-basics`
- `https://victorpoke-champions.com/ja/guide/vgc-basics`
- `https://victorpoke-champions.com/zh-TW/guide/ev-training`
- `https://victorpoke-champions.com/en/guide/ev-training`
- `https://victorpoke-champions.com/ja/guide/ev-training`
- `https://victorpoke-champions.com/zh-TW/guide/speed-tiers`
- `https://victorpoke-champions.com/en/guide/speed-tiers`
- `https://victorpoke-champions.com/ja/guide/speed-tiers`
- `https://victorpoke-champions.com/zh-TW/terms`
- `https://victorpoke-champions.com/en/terms`
- `https://victorpoke-champions.com/ja/terms`

## 3) 觀測後再送審

在 Search Console Coverage 觀測 7~14 天，確認重要頁不在「已探索，尚未建立索引」後，再重送 AdSense。
