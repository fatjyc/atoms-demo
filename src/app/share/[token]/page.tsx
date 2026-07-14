import { notFound } from "next/navigation";
import { findPublicSnapshotShare } from "@/server/delivery/share-repository";
import { PublicShareClient } from "./public-share-client";

export const dynamic = "force-dynamic";

export default async function PublicSharePage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const share = findPublicSnapshotShare(token);
    if (!share) notFound();
    return <PublicShareClient projectName={share.project.name} snapshot={share.snapshot} />;
}
