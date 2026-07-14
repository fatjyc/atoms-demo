import { NextResponse } from "next/server";
import { findPublicSnapshotShare } from "@/server/delivery/share-repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const share = findPublicSnapshotShare(token);
    if (!share) return NextResponse.json({ error: "分享内容不可用" }, { status: 404 });
    return NextResponse.json(share, { headers: { "cache-control": "no-store" } });
}
