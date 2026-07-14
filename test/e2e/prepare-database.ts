import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const databasePath = process.env.DATABASE_PATH ?? path.resolve("data/e2e/atoms-demo.db");
mkdirSync(path.dirname(databasePath), { recursive: true });

for (const suffix of ["", "-shm", "-wal"]) {
    rmSync(`${databasePath}${suffix}`, { force: true });
}

execFileSync(process.execPath, ["--import", "tsx", "src/server/db/migrate.ts"], {
    cwd: process.cwd(),
    env: {
        ...process.env,
        DATABASE_PATH: databasePath,
        AI_PROVIDER: "mock",
        COOKIE_SECURE: "false"
    },
    stdio: "inherit"
});
