/**
 * Retry happens at the smallest useful level. Client-safe, pure.
 *
 *   scene 4 failed        -> regenerate scene 4 only
 *   assembly failed       -> re-run assembly only (clips are kept)
 *   scene planning failed -> re-run scene planning
 *   plan generation failed-> regenerate the plan
 *
 * The functions here decide WHAT to reset; the service applies it.
 */

import type { FailedStage, JobStatus, SceneStatus } from "./status";

export interface RetryPlan {
  /** Status the job re-enters. */
  nextStatus: Extract<JobStatus, "PLAN_GENERATING" | "SCENE_PLANNING" | "GENERATING" | "ASSEMBLING">;
  /** Scene ids to reset to PENDING before continuing (never siblings that succeeded). */
  resetSceneIds: string[];
  /** Whether existing scene clips are kept. */
  keepsCompletedScenes: boolean;
}

export class RetryNotPossibleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryNotPossibleError";
  }
}

export function computeRetryPlan(
  job: { status: JobStatus; failedStage: FailedStage | null },
  scenes: readonly { id: string; status: SceneStatus }[],
  requestedSceneId?: string | null,
): RetryPlan {
  if (job.status !== "FAILED") {
    throw new RetryNotPossibleError("Only a failed video can be retried.");
  }

  switch (job.failedStage) {
    case "PLAN":
      return { nextStatus: "PLAN_GENERATING", resetSceneIds: [], keepsCompletedScenes: false };

    case "SCENE_PLAN":
      return { nextStatus: "SCENE_PLANNING", resetSceneIds: [], keepsCompletedScenes: false };

    case "ASSEMBLY":
      return { nextStatus: "ASSEMBLING", resetSceneIds: [], keepsCompletedScenes: true };

    case "GENERATION": {
      const failedScenes = scenes.filter((s) => s.status === "FAILED");
      if (requestedSceneId) {
        const target = failedScenes.find((s) => s.id === requestedSceneId);
        if (!target) {
          throw new RetryNotPossibleError("That scene is not in a failed state.");
        }
        return { nextStatus: "GENERATING", resetSceneIds: [target.id], keepsCompletedScenes: true };
      }
      if (failedScenes.length === 0) {
        // Failure was recorded but every scene is fine (e.g. a timeout on a
        // scene that later reported success) - resume generation as is.
        return { nextStatus: "GENERATING", resetSceneIds: [], keepsCompletedScenes: true };
      }
      return {
        nextStatus: "GENERATING",
        resetSceneIds: failedScenes.map((s) => s.id),
        keepsCompletedScenes: true,
      };
    }

    default:
      throw new RetryNotPossibleError("This video has no recorded failure stage to retry.");
  }
}
