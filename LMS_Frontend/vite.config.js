import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    watch: {
      ignored: ['**/src-tauri/target/**', '**/src-tauri/resources/**'],
    },
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
})
