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
            NEXT_DIST_DIR: ".next-e2e",
            AI_PROVIDER: "mock",
            COOKIE_SECURE: "false",
            REGISTRATION_MODE: process.env.E2E_REGISTRATION_MODE ?? "open",
            REGISTRATION_ALLOWED_EMAILS: process.env.E2E_REGISTRATION_ALLOWED_EMAILS ?? "",
            RUNS_ENABLED: "true",
            DEMO_CREDITS_PER_WORKSPACE: "100",
            MAX_ACTIVE_RUNS_GLOBAL: "10",
            MAX_DAILY_RUN_CREDITS: "1000",
            REGISTRATION_RATE_LIMIT: "1000",
            LOGIN_RATE_LIMIT: "1000",
            RUN_RATE_LIMIT: "1000",
            RATE_LIMIT_HASH_SECRET: "e2e-rate-limit-secret",
            TRUST_PROXY_HEADERS: "false"
        }
    }
});
