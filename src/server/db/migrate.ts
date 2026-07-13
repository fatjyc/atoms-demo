import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { db, sqlite } from "./client";

migrate(db, { migrationsFolder: "./drizzle" });
sqlite.close();

console.log("数据库迁移完成");
