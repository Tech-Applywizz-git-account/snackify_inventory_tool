import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/reporting',
  use: { baseURL: 'http://127.0.0.1:5189', channel: 'chrome', headless: true, viewport: { width: 1440, height: 1000 } },
  reporter: 'list',
  webServer: { command: 'npm run dev -- --host 127.0.0.1 --port 5189 --strictPort', url: 'http://127.0.0.1:5189', reuseExistingServer: false },
});
