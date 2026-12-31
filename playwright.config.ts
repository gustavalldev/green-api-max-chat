import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5197'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  reporter: 'list',
  // Both browsers use the same local FIFO simulator, one session at a time.
  workers: 1,
  use: { baseURL, reducedMotion: 'reduce' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: {
      browserName: 'webkit',
      launchOptions: { executablePath: process.env.WEBKIT_EXECUTABLE_PATH },
    } },
  ],
  webServer: {
    command: 'node --import ./tests/mock-green.mjs ./node_modules/vite/bin/vite.js preview --port 5197 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
})
