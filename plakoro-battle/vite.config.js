import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // 與主站同一個網域，掛在 /plakoro/ 底下
  base: '/plakoro/',
  plugins: [vue()],
  server: { port: 5180, strictPort: true },
  build: {
    // 直接輸出到主站建置結果裡的子資料夾，一起部署到同一個 Hosting
    outDir: '../poke-champions-frontend/dist/plakoro',
    emptyOutDir: true,
  },
})
