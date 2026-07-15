import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { demoCreditAccounts, demoUsageLedger, projects, runs, runSteps } from "@/server/db/schema";
import type { ProviderName } from "@/server/agents/providers";
import { getGuardrailConfig } from "./config";
import { GuardrailError } from "./errors";
import { consumeRateLimit } from "./rate-limit";
import { activeRunCounts, dailyReservedCredits, ensureCreditAccount, utcDay } from "./usage";

export interface RunAdmissionInput {
    workspaceId: string;
    projectId: string;
    mode: "quick" | "team";
    request: string;
    provider: ProviderName;
    model: string;
    planning?: boolean;
}

export function admitRun(input: RunAdmissionInput, now = new Date()): string {
    const config = getGuardrailConfig();
    if (!config.runConfigValid) {
        console.error("Guardrail run configuration is invalid");
        throw new GuardrailError("guardrail_configuration_invalid", "生成服务安全配置暂不可用，请联系维护者", 503);
    }
    if (!config.runsEnabled) throw new GuardrailError("runs_paused", "生成服务正在维护，历史项目和预览仍可访问", 503);

    const cost = input.mode === "team" ? config.teamRunCost : config.quickRunCost;
    return db.transaction((tx) => {
        const project = tx.select({ workspaceId: projects.workspaceId, currentSnapshotId: projects.currentSnapshotId })
            .from(projects)
            .where(eq(projects.id, input.projectId))
            .get();
        if (!project || project.workspaceId !== input.workspaceId) throw new Error("项目不属于当前 Workspace");

        const account = ensureCreditAccount(tx, input.workspaceId, now);
        const remaining = account.grantedCredits - account.consumedCredits;
        if (remaining < cost) {
            throw new GuardrailError("credits_exhausted", `体验点不足：${input.mode === "team" ? "开发团队" : "工程师"}模式需要 ${cost} 点，当前剩余 ${Math.max(0, remaining)} 点`, 403);
        }

        const active = activeRunCounts(tx, input.workspaceId);
        if (active.workspace >= config.maxActiveRunsPerWorkspace) {
            throw new GuardrailError("workspace_busy", "当前工作空间已有任务运行中，请等待完成后再试", 429, 30);
        }
        if (active.global >= config.maxActiveRunsGlobal) {
            throw new GuardrailError("system_busy", "当前体验人数较多，请稍后再试", 429, 30);
        }

        const day = utcDay(now);
        if (dailyReservedCredits(tx, day) + cost > config.maxDailyRunCredits) {
            throw new GuardrailError("daily_budget_exhausted", "今日公开体验额度已用完，请明天再试", 429);
        }

        const runId = randomUUID();
        const planning = input.mode === "team" && input.planning === true;
        tx.insert(runs).values({
            id: runId,
            projectId: input.projectId,
            mode: input.mode,
            request: input.request,
            baseSnapshotId: project.currentSnapshotId,
            status: planning ? "planning" : "queued",
            provider: input.provider,
            model: input.model,
            startedAt: planning ? now : null,
            createdAt: now
        }).run();

        if (!planning) {
            const agents = input.mode === "team" ? ["planner", "architect", "builder", "qa"] as const : ["builder", "qa"] as const;
            tx.insert(runSteps).values(agents.map((agent, sequence) => ({
                id: randomUUID(),
                runId,
                agent,
                sequence,
                status: "queued" as const
            }))).run();
        }

        tx.update(demoCreditAccounts).set({
            consumedCredits: account.consumedCredits + cost,
            updatedAt: now
        }).where(eq(demoCreditAccounts.workspaceId, input.workspaceId)).run();
        tx.insert(demoUsageLedger).values({
            id: randomUUID(),
            workspaceId: input.workspaceId,
            runId,
            mode: input.mode,
            eventType: "reserved",
            credits: cost,
            utcDay: day,
            createdAt: now
        }).run();
        return runId;
    });
}

export function admitRunRequest(request: Request, input: RunAdmissionInput): string {
    consumeRateLimit("run", request);
    return admitRun(input);
}
