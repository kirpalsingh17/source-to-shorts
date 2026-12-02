/**
 * Workflow statuses and allowed transitions. Client-safe.
 *
 * Statuses are explicit on purpose: the UI must always know exactly where a
 * job is. There is no generic "processing" state.
 */

export const SOURCE_STATUSES = ["UPLOADING", "EXTRACTING", "READY", "FAILED"] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

export const ANALYSIS_STATUSES = ["RUNNING", "READY", "FAILED"] as const;
export type AnalysisStatus = (typeof ANALYSIS_STATUSES)[number];

export const JOB_STATUSES = [
  "DRAFT",
  "PLAN_GENERATING",
  "PLAN_READY",
  "PLAN_EDITED",
  "CONFIRMED",
  "SCENE_PLANNING",
  "GENERATING",
  "ASSEMBLING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const FAILED_STAGES = ["PLAN", "SCENE_PLAN", "GENERATION", "ASSEMBLY"] as const;
export type FailedStage = (typeof FAILED_STAGES)[number];

export const SCENE_STATUSES = ["PENDING", "GENERATING", "DOWNLOADING", "COMPLETED", "FAILED"] as const;
export type SceneStatus = (typeof SCENE_STATUSES)[number];

export const BATCH_STATUSES = [
  "DRAFT",
  "PLANNING",
  "PLANS_READY",
  "GENERATING",
  "COMPLETED",
  "PARTIAL_SUCCESS",
  "FAILED",
] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export const PLAN_STATUSES = ["DRAFT", "CONFIRMED", "SUPERSEDED"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/** Legal job transitions. Anything not listed is rejected by the service. */
const JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  DRAFT: ["PLAN_GENERATING", "CANCELLED"],
  PLAN_GENERATING: ["PLAN_READY", "FAILED", "CANCELLED"],
  PLAN_READY: ["PLAN_EDITED", "CONFIRMED", "PLAN_GENERATING", "CANCELLED"],
  PLAN_EDITED: ["PLAN_EDITED", "CONFIRMED", "PLAN_GENERATING", "CANCELLED"],
  CONFIRMED: ["SCENE_PLANNING", "PLAN_READY", "PLAN_EDITED", "CANCELLED"],
  SCENE_PLANNING: ["GENERATING", "FAILED", "CANCELLED"],
  GENERATING: ["ASSEMBLING", "FAILED", "CANCELLED"],
  ASSEMBLING: ["COMPLETED", "FAILED", "CANCELLED"],
  // A completed video can be extended: one more scene is appended and
  // generation resumes for just that scene (see lib/services/extendService.ts).
  COMPLETED: ["GENERATING"],
  // Retry re-enters exactly the stage that failed (see lib/domain/retry.ts).
  FAILED: ["PLAN_GENERATING", "SCENE_PLANNING", "GENERATING", "ASSEMBLING", "CANCELLED"],
  CANCELLED: [],
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return JOB_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: JobStatus, to: JobStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal job transition ${from} -> ${to}`);
  }
}

export function isJobTerminal(status: JobStatus): boolean {
  return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
}

/** Jobs the poller must advance (external work may be in flight). */
export function isJobActive(status: JobStatus): boolean {
  return status === "SCENE_PLANNING" || status === "GENERATING" || status === "ASSEMBLING";
}

export function isJobEditable(status: JobStatus): boolean {
  return status === "PLAN_READY" || status === "PLAN_EDITED" || status === "CONFIRMED";
}

export function hasStartedGeneration(status: JobStatus): boolean {
  return (
    status === "SCENE_PLANNING" ||
    status === "GENERATING" ||
    status === "ASSEMBLING" ||
    status === "COMPLETED"
  );
}

export function isSceneTerminal(status: SceneStatus): boolean {
  return status === "COMPLETED" || status === "FAILED";
}

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  DRAFT: "Draft",
  PLAN_GENERATING: "Creating video plan",
  PLAN_READY: "Plan ready for review",
  PLAN_EDITED: "Plan edited",
  CONFIRMED: "Confirmed",
  SCENE_PLANNING: "Preparing scenes",
  GENERATING: "Generating",
  ASSEMBLING: "Assembling final video",
  COMPLETED: "Completed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

export const BATCH_STATUS_LABEL: Record<BatchStatus, string> = {
  DRAFT: "Draft",
  PLANNING: "Creating plans",
  PLANS_READY: "Plans ready",
  GENERATING: "Generating",
  COMPLETED: "All videos completed",
  PARTIAL_SUCCESS: "Partially completed",
  FAILED: "All videos failed",
};

export const FAILED_STAGE_LABEL: Record<FailedStage, string> = {
  PLAN: "video plan generation",
  SCENE_PLAN: "scene planning",
  GENERATION: "clip generation",
  ASSEMBLY: "final assembly",
};

/**
 * Real stage checklist for one job. Never a percentage: Veo does not report
 * progress, so every step is either done, active or waiting.
 */
export type StepState = "done" | "active" | "todo" | "failed";

export interface StageStep {
  key: string;
  label: string;
  state: StepState;
}

export function buildStageChecklist(job: {
  status: JobStatus;
  failedStage: FailedStage | null;
  scenes: { sceneIndex: number; status: SceneStatus }[];
}): StageStep[] {
  const s = job.status;
  const failed = s === "FAILED";
  const stage = job.failedStage;

  const after = (reached: boolean, isActive: boolean, failedHere: boolean): StepState =>
    failedHere ? "failed" : isActive ? "active" : reached ? "done" : "todo";

  const planConfirmed = ["CONFIRMED", "SCENE_PLANNING", "GENERATING", "ASSEMBLING", "COMPLETED"].includes(s) ||
    (failed && stage !== "PLAN");
  const scenePlanDone = ["GENERATING", "ASSEMBLING", "COMPLETED"].includes(s) ||
    (failed && (stage === "GENERATION" || stage === "ASSEMBLY"));

  const steps: StageStep[] = [
    { key: "plan", label: "Plan confirmed", state: after(planConfirmed, false, failed && stage === "PLAN") },
    {
      key: "scenes",
      label: "Scene plan created",
      state: after(scenePlanDone, s === "SCENE_PLANNING", failed && stage === "SCENE_PLAN"),
    },
  ];

  const sorted = [...job.scenes].sort((a, b) => a.sceneIndex - b.sceneIndex);
  for (const scene of sorted) {
    const n = scene.sceneIndex + 1;
    let state: StepState = "todo";
    if (scene.status === "COMPLETED") state = "done";
    else if (scene.status === "FAILED") state = "failed";
    else if (scene.status === "GENERATING" || scene.status === "DOWNLOADING") state = "active";
    steps.push({
      key: `scene-${scene.sceneIndex}`,
      label:
        state === "done"
          ? `Scene ${n} generated`
          : state === "active"
            ? `Scene ${n} generating`
            : state === "failed"
              ? `Scene ${n} failed`
              : `Scene ${n} waiting`,
      state,
    });
  }

  steps.push({
    key: "assembly",
    label: s === "COMPLETED" ? "Final video assembled" : "Final assembly",
    state: after(s === "COMPLETED", s === "ASSEMBLING", failed && stage === "ASSEMBLY"),
  });

  return steps;
}
