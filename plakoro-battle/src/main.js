import { createApp } from 'vue'
import App from './App.vue'
import router from './router.js'
import i18n from './i18n/index.js'
import './style.css'
import { initAuth } from './game/account/auth.js'

createApp(App).use(i18n).use(router).mount('#app')

// 登入狀態在背景確認，不擋住頁面顯示
initAuth()
