import Database from "better-sqlite3";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";

let checkpointDatabase: Database.Database | undefined;
let checkpointSaver: SqliteSaver | undefined;

function checkpointDatabasePath() {
    if (process.env.SKIP_DB_MIGRATIONS === "true") return ":memory:";
    return process.env.DATABASE_PATH ?? "./data/atoms-demo.db";
}

export function getGraphCheckpointer() {
    if (checkpointSaver) return checkpointSaver;
    checkpointDatabase = new Database(checkpointDatabasePath());
    if (checkpointDatabasePath() !== ":memory:") checkpointDatabase.pragma("journal_mode = WAL");
    checkpointDatabase.pragma("busy_timeout = 5000");
    checkpointSaver = new SqliteSaver(checkpointDatabase);
    return checkpointSaver;
}

export function graphRunnableConfig(runId: string) {
    return { configurable: { thread_id: runId, checkpoint_ns: "" } };
}

export async function hasGraphCheckpoint(runId: string) {
    return Boolean(await getGraphCheckpointer().getTuple(graphRunnableConfig(runId)));
}

export function closeGraphCheckpointerForTests() {
    checkpointDatabase?.close();
    checkpointDatabase = undefined;
    checkpointSaver = undefined;
}
