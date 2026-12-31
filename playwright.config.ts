import { defineConfig } from "@playwright/test";

const port = Number(process.env.UNICHAT_SMOKE_PORT || 8799);

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    headless: true,
  },
  webServer: {
    command: `npx tsx src/cli.ts serve --port ${port} --data .unichat-playwright`,
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      ...process.env,
      UNICHAT_ALLOW_INSECURE: "1",
    },
  },
});
