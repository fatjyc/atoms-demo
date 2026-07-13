import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db/client";

export const runtime = "nodejs";

export async function GET() {
    db.run(sql`select 1`);

    return NextResponse.json({
        status: "ok",
        database: "sqlite",
        timestamp: new Date().toISOString()
    });
}
