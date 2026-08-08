import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { fileURLToPath } from 'url'
import { dirname, resolve } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [basicSsl(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 6290,
    proxy: {
      '/graphql': { target: 'http://localhost:6767', ws: true },
      '/dav': 'http://localhost:6767',
      '/asset': 'http://localhost:6767',
      '/immich': 'http://localhost:6767',
      '/upload': 'http://localhost:6767',
      '/logs': 'http://localhost:6767',
      '/file': 'http://localhost:6767',
      '/f': 'http://localhost:6767',
    },
  },
})
