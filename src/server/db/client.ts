import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import path from "node:path";
import * as schema from "./schema";

const isBuildTime = process.env.SKIP_DB_MIGRATIONS === "true";
const databasePath = isBuildTime ? ":memory:" : process.env.DATABASE_PATH ?? "./data/atoms-demo.db";

if (!isBuildTime) mkdirSync(path.dirname(databasePath), { recursive: true });

const sqlite = new Database(databasePath);
if (!isBuildTime) sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
sqlite.pragma("busy_timeout = 5000");

export const db = drizzle(sqlite, { schema });

if (process.env.NODE_ENV === "production" && process.env.SKIP_DB_MIGRATIONS !== "true") {
    migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
}

export { sqlite };
