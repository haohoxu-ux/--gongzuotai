import { defineConfig } from "@playwright/test";
import { join } from "node:path";

const localBrowser = process.env.PLAYWRIGHT_BROWSER_CHANNEL;
const externalServer = process.env.WORKBENCH_TEST_URL;
const baseURL = externalServer ?? "http://127.0.0.1:3217";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  use: { baseURL, channel: localBrowser, trace: "retain-on-failure" },
  webServer: externalServer ? undefined : {
    command: "node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3217",
    url: baseURL,
    timeout: 120_000,
    env: { WORKBENCH_STORE: join(process.cwd(), ".local", "e2e-" + Date.now() + ".json") },
  },
});

