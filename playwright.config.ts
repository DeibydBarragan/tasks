import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60000,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3317", serviceWorkers: "block" },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3317",
    url: "http://127.0.0.1:3317/login",
    reuseExistingServer: false,
  },
});
