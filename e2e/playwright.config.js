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
  // The local server's certificate is self-signed. ignoreHTTPSErrors alone lets Chromium fail each TLS handshake and
  // restart the request, and a page that opens many connections can run out of restarts (net::ERR_TOO_MANY_RETRIES):
  // trusting it at launch makes every handshake succeed the first time.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--ignore-certificate-errors"] } } }],
  webServer: {
    command: `node serve.js ${PORT}`,
    url: `${origin}/api/board`,
    ignoreHTTPSErrors: true,
    timeout: 120_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
