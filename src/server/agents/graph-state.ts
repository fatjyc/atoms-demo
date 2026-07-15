import { Annotation } from "@langchain/langgraph";
import { z } from "zod";

export const graphResumeSignalSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("plan_approved"), planId: z.string().uuid() }),
    z.object({ type: z.literal("plan_adjusted"), planId: z.string().uuid(), sourceMessageId: z.string().uuid() }),
    z.object({ type: z.literal("validation_received"), validationArtifactId: z.string().uuid().optional() }),
    z.object({ type: z.literal("cancelled"), reason: z.string().min(1).max(500).default("用户取消运行") })
]);

export type GraphResumeSignal = z.infer<typeof graphResumeSignalSchema>;
export type GraphTerminalStatus = "completed" | "failed" | "cancelled";

export const DevelopmentGraphState = Annotation.Root({
    runId: Annotation<string>,
    projectId: Annotation<string>,
    workspaceId: Annotation<string>,
    sourceMessageId: Annotation<string>,
    mode: Annotation<"quick" | "team">,
    planId: Annotation<string | null>,
    currentStepId: Annotation<string | null>,
    currentTaskId: Annotation<string | null>,
    validationArtifactId: Annotation<string | null>,
    repairCount: Annotation<number>,
    resumeSignalType: Annotation<GraphResumeSignal["type"] | null>,
    terminalStatus: Annotation<GraphTerminalStatus | null>,
    terminalReason: Annotation<string | null>,
    snapshotId: Annotation<string | null>
});

export type DevelopmentGraphStateValue = typeof DevelopmentGraphState.State;

export function initialDevelopmentGraphState(input: {
    runId: string;
    projectId: string;
    workspaceId: string;
    sourceMessageId: string;
    mode: "quick" | "team";
}): DevelopmentGraphStateValue {
    return {
        ...input,
        planId: null,
        currentStepId: null,
        currentTaskId: null,
        validationArtifactId: null,
        repairCount: 0,
        resumeSignalType: null,
        terminalStatus: null,
        terminalReason: null,
        snapshotId: null
    };
}
