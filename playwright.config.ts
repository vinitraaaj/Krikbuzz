import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/e2e.spec.ts',
  fullyParallel: false,
  timeout: 30000,
  expect: { timeout: 10000 },
  use: {
    baseURL: process.env.E2E_URL ?? 'http://127.0.0.1:3001',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.E2E_URL
    ? undefined
    : {
        command: 'npm run build && node --import tsx server/index.ts',
        url: 'http://127.0.0.1:3001/api/health',
        reuseExistingServer: false,
        timeout: 60000,
        env: {
          BIND_HOST: '127.0.0.1',
          LLM_API_KEY: '',
          GROQ_KEY_FILE: '',
          PORT: '3001',
          DATABASE_PATH: './data/e2e.sqlite',
        },
      },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
