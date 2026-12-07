import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  test: {
    setupFiles: ['./src/test/setup.js'],
  },
  server: {
    proxy: {
      // PLAKORO 對戰站是另一個專案（plakoro-battle，port 5180）；開發時轉送過去，和正式環境一樣在同一個網域下切換
      '/plakoro': {
        target: 'http://localhost:5180',
        ws: true,
      },
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
})
