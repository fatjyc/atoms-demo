import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const databasePath = path.resolve("data/e2e/atoms-demo.db");

export default defineConfig({
    testDir: "./test/e2e",
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 2 : 0,
    reporter: [["list"], ["html", { open: "never" }]],
    use: {
        baseURL: `http://127.0.0.1:${port}`,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        video: "retain-on-failure"
    },
    projects: [
        {
            name: "chromium",
            use: { ...devices["Desktop Chrome"] }
        }
    ],
    webServer: {
        command: "pnpm test:e2e:server",
        url: `http://127.0.0.1:${port}/api/health`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
            DATABASE_PATH: databasePath,
            AI_PROVIDER: "mock",
            COOKIE_SECURE: "false"
        }
    }
});
