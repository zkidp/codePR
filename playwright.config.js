import { defineConfig, devices } from '@playwright/test';

const PORT = 7879; // separate from dev port (7878) to avoid conflicts

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,    // one dashboard server; sequential is fine
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } }
  ],
  webServer: {
    command: `node src/dashboard/server.js`,
    url: `http://localhost:${PORT}/`,
    timeout: 10_000,
    reuseExistingServer: !process.env.CI,
    env: {
      CODEPR_PORT: String(PORT),
      CODEPR_REPO: process.cwd()
    },
    stdout: 'pipe',
    stderr: 'pipe'
  }
});
