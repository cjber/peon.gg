import { defineConfig, devices } from "@playwright/test";

// Another worktree may be testing on the usual port.
const PORT = process.env.E2E_PORT || 8799;
const origin = `https://localhost:${PORT}`;

// One server and one database, so the tests take turns.
export default defineConfig({
  testDir: ".",
  outputDir: "results/failures",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { baseURL: origin, ignoreHTTPSErrors: true, screenshot: "only-on-failure", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    command: `node serve.js ${PORT}`,
    url: `${origin}/api/board`,
    ignoreHTTPSErrors: true,
    timeout: 120_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
