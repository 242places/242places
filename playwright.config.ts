import { defineConfig, devices } from "@playwright/test";

// Accessibility scan of the built public site (#71). Run `npm run build:site`
// first. Set SITE_URL to scan a server that is already running instead.
const siteUrl = process.env.SITE_URL;
const port = Number(process.env.A11Y_PORT ?? 3100);
const baseURL = siteUrl ?? `http://127.0.0.1:${port}`;
const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: "tests/a11y",
  testMatch: /\.a11y\.ts$/,
  fullyParallel: true,
  forbidOnly: ci,
  // An axe scan is deterministic: a retry would hide a real regression.
  retries: 0,
  ...(ci ? { workers: 2 } : {}),
  timeout: 60_000,
  reporter: [
    [ci ? "github" : "list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  use: {
    baseURL,
    // Reveal transitions animate opacity; scan the settled page.
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "desktop-light",
      use: { ...devices["Desktop Chrome"], colorScheme: "light" },
    },
    {
      name: "desktop-dark",
      use: { ...devices["Desktop Chrome"], colorScheme: "dark" },
    },
    {
      name: "mobile-light",
      use: { ...devices["Pixel 7"], colorScheme: "light" },
    },
  ],
  ...(siteUrl
    ? {}
    : {
        webServer: {
          command: "node scripts/serve-site.mjs",
          url: `${baseURL}/health/ready`,
          env: { PORT: String(port) },
          reuseExistingServer: false,
          timeout: 120_000,
        },
      }),
});
