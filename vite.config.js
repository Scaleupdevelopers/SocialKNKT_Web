import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: loadEnv(mode, process.cwd(), 'DEV_API_PROXY_TARGET').DEV_API_PROXY_TARGET
          || 'https://api.socialknkt.com',
        changeOrigin: true,
      },
    },
  },
}))
