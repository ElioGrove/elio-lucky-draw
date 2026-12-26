import process from 'node:process'
import { defineConfig } from '@playwright/test'

const production = process.env.PLAYWRIGHT_PRODUCTION === '1'
const baseURL = production ? 'https://luck.thus.chat' : 'http://127.0.0.1:43817'
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: production ? 90000 : 45000,
  expect: { timeout: production ? 15000 : 5000 },
  use: {
    baseURL,
    actionTimeout: production ? 20000 : 10000,
    viewport: { width: 1440, height: 900 },
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
  },
  webServer: production
    ? undefined
    : {
        command: 'pnpm exec vite preview --host 127.0.0.1 --port 43817 --strictPort',
        url: baseURL,
      },
})
