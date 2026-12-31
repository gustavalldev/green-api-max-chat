import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { greenApi } from './server/green.ts'

export default defineConfig({
  plugins: [
    react(), tailwindcss(),
    {
      name: 'local-green-api',
      configureServer(server) { server.middlewares.use('/api', greenApi) },
      configurePreviewServer(server) { server.middlewares.use('/api', greenApi) },
    },
  ],
  server: { host: '127.0.0.1', cors: false },
  preview: { host: '127.0.0.1', cors: false },
})
