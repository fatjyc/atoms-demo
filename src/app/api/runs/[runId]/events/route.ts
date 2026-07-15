import { getRun, listRunEvents } from "@/server/agents/run-repository";
import { findWorkspaceProject } from "@/server/repositories/projects";
import { getWorkspaceId } from "@/server/workspace-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const terminal = new Set(["planning_failed", "completed", "failed", "cancelled"]);

export async function GET(request: Request, { params }: { params: Promise<{ runId: string }> }) {
    const { runId } = await params;
    const runRecord = getRun(runId);
    const workspaceId = await getWorkspaceId();
    if (!runRecord || !workspaceId || !(await findWorkspaceProject(runRecord.projectId, workspaceId))) {
        return new Response("Not found", { status: 404 });
    }
    const encoder = new TextEncoder();
    const lastEventId = Number(request.headers.get("last-event-id") ?? 0);

    const stream = new ReadableStream({
        async start(controller) {
            let sequence = Number.isFinite(lastEventId) ? lastEventId : 0;
            const sendPending = () => {
                for (const event of listRunEvents(runId, sequence)) {
                    sequence = event.sequence;
                    controller.enqueue(encoder.encode(`id: ${event.sequence}\nevent: ${event.eventType}\ndata: ${event.payloadJson}\n\n`));
                }
            };

            sendPending();
            const timer = setInterval(() => {
                const run = getRun(runId);
                if (!run) {
                    clearInterval(timer);
                    controller.close();
                    return;
                }
                sendPending();
                if (terminal.has(run.status)) {
                    clearInterval(timer);
                    controller.close();
                }
            }, 300);

            request.signal.addEventListener("abort", () => clearInterval(timer), { once: true });
        }
    });

    return new Response(stream, {
        headers: {
            "content-type": "text/event-stream",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive"
        }
    });
}
