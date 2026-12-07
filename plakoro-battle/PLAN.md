# PLAKORO 站開發計畫

記錄預計開發、尚未完成的功能。做完的項目從這裡移除。

## 預計項目

### Rank

- 狀態：待開發
- 內容：依對戰成績排出玩家排名。
- 目前進度：導覽列「對戰」分組已有入口，網址 `/:locale/rank`，點進去顯示「待開發」（`src/pages/ComingSoonPage.vue`）。
- 待決定：計分方式、採計哪些對戰（好友對戰／之後的配對對戰）、是否需要登入、賽季與重置規則。

### 骰組勝率

- 狀態：待開發
- 內容：統計各種骰組在對戰中的勝率。
- 目前進度：導覽列「資料」分組已有入口，網址 `/:locale/dice-stats`，點進去顯示「待開發」（`src/pages/ComingSoonPage.vue`）。
- 待決定：對戰結果的資料來源與儲存方式、「骰組」的統計單位（能量骰配置、是否含寶可夢與招式）、樣本數門檻。

## 上線時要一起做的事

兩個頁面目前標記為 `meta.comingSoon`，因此：

- 帶有 `noindex`，不被搜尋引擎收錄（`src/router.js` 的 `setRobots`）。
- 沒有列入 `vite.config.js` 的 sitemap。

功能完成後，把路由換成正式頁面、拿掉 `comingSoon`、把路徑加進 sitemap，並更新 `meta.rank`、`meta.diceStats` 的說明文字。
