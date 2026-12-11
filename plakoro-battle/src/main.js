import { createApp } from 'vue'
import App from './App.vue'
import router from './router.js'
import i18n from './i18n/index.js'
import './style.css'
import { initAuth } from './game/account/auth.js'
import { loadRemoteChips } from './game/chips.js'

// 晶片資料以資料庫為準：先讀（最多等 2.5 秒），讀不到就用網站打包的版本，再顯示頁面
loadRemoteChips().finally(() => {
  createApp(App).use(i18n).use(router).mount('#app')
})

// 登入狀態在背景確認，不擋住頁面顯示
initAuth()
