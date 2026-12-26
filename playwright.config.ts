import process from 'node:process'
import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:43817'
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 45000,
  use: {
    baseURL,
    actionTimeout: 10000,
    viewport: { width: 1440, height: 900 },
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 43817 --strictPort',
    url: baseURL,
  },
})
