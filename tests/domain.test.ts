import { describe, expect, it } from "vitest";

import { buildSceneDurations } from "@/lib/domain/planning";
import { computeRetryPlan, RetryNotPossibleError } from "@/lib/domain/retry";
import { MAX_SELECTED_CONCEPTS, SELECTION_LIMIT_MESSAGE, toggleConceptSelection } from "@/lib/domain/selection";
import { assertTransition, buildStageChecklist, canTransition, isJobActive, isJobTerminal } from "@/lib/domain/status";
import { MAX_SCENES_PER_VIDEO } from "@/lib/config/models";

describe("concept selection (max 4)", () => {
  it("allows up to four and refuses the fifth without deselecting anything", () => {
    let selected: string[] = [];
    for (const id of ["a", "b", "c", "d"]) {
      const r = toggleConceptSelection(selected, id);
      expect(r.changed).toBe(true);
      selected = r.selectedIds;
    }
    expect(selected).toHaveLength(MAX_SELECTED_CONCEPTS);

    const fifth = toggleConceptSelection(selected, "e");
    expect(fifth.changed).toBe(false);
    expect(fifth.message).toBe(SELECTION_LIMIT_MESSAGE);
    expect(fifth.message).toBe("You can create up to 4 videos at a time.");
    expect(fifth.selectedIds).toEqual(["a", "b", "c", "d"]);
  });

  it("toggles an already selected concept off", () => {
    const r = toggleConceptSelection(["a", "b"], "a");
    expect(r.selectedIds).toEqual(["b"]);
  });
});

describe("duration -> scene structure", () => {
  it("builds the documented structures at 720p", () => {
    expect(buildSceneDurations(20, "720p").durations).toEqual([8, 8, 4]);
    expect(buildSceneDurations(30, "720p").durations).toEqual([8, 8, 8, 6]);
    expect(buildSceneDurations(40, "720p").durations).toEqual([8, 8, 8, 8, 8]);
    expect(buildSceneDurations(60, "720p").durations).toEqual([8, 8, 8, 8, 8, 8, 8, 4]);
  });

  it("absorbs a 2 second remainder as 6 + 4", () => {
    const s = buildSceneDurations(18, "720p");
    expect(s.durations).toEqual([8, 6, 4]);
    expect(s.plannedSeconds).toBe(18);
  });

  it("composes identically regardless of resolution and reports the planned vs target difference", () => {
    const s = buildSceneDurations(30, "1080p");
    expect(s.durations).toEqual([8, 8, 8, 6]);
    expect(s.plannedSeconds).toBe(30);
    expect(s.targetSeconds).toBe(30);
    expect(buildSceneDurations(30, "1080p").durations).toEqual(buildSceneDurations(30, "720p").durations);
  });

  it("keeps a target that is itself a valid single-clip length as ONE clip, not composed", () => {
    expect(buildSceneDurations(4).durations).toEqual([4]);
    expect(buildSceneDurations(6).durations).toEqual([6]);
    expect(buildSceneDurations(8).durations).toEqual([8]);
    expect(buildSceneDurations(10).durations).toEqual([10]);
  });

  it("caps the scene count", () => {
    expect(buildSceneDurations(600, "720p").durations.length).toBeLessThanOrEqual(MAX_SCENES_PER_VIDEO);
  });
});

describe("job status transitions", () => {
  it("follows the happy path", () => {
    const path = ["DRAFT", "PLAN_GENERATING", "PLAN_READY", "PLAN_EDITED", "CONFIRMED", "SCENE_PLANNING", "GENERATING", "ASSEMBLING", "COMPLETED"] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i], path[i + 1])).toBe(true);
  });

  it("rejects skipping review or leaving a truly terminal state", () => {
    expect(canTransition("DRAFT", "GENERATING")).toBe(false);
    expect(canTransition("PLAN_READY", "SCENE_PLANNING")).toBe(false);
    // CANCELLED has no way out; COMPLETED is the one exception (see below).
    expect(canTransition("CANCELLED", "GENERATING")).toBe(false);
    expect(() => assertTransition("COMPLETED", "FAILED")).toThrow(/Illegal job transition/);
  });

  it("lets a completed video be extended with one more scene", () => {
    // The one deliberate exception to "COMPLETED is terminal": the extend
    // flow (lib/services/extendService.ts) appends a scene and resumes
    // generation for just that scene.
    expect(canTransition("COMPLETED", "GENERATING")).toBe(true);
  });

  it("lets FAILED re-enter exactly the failed stage", () => {
    expect(canTransition("FAILED", "PLAN_GENERATING")).toBe(true);
    expect(canTransition("FAILED", "SCENE_PLANNING")).toBe(true);
    expect(canTransition("FAILED", "GENERATING")).toBe(true);
    expect(canTransition("FAILED", "ASSEMBLING")).toBe(true);
    expect(canTransition("FAILED", "COMPLETED")).toBe(false);
  });

  it("classifies active and terminal states", () => {
    expect(isJobActive("GENERATING")).toBe(true);
    expect(isJobActive("PLAN_READY")).toBe(false);
    expect(isJobTerminal("FAILED")).toBe(true);
    expect(isJobTerminal("ASSEMBLING")).toBe(false);
  });

  it("builds a real stage checklist (no percentages)", () => {
    const steps = buildStageChecklist({
      status: "GENERATING",
      failedStage: null,
      scenes: [
        { sceneIndex: 0, status: "COMPLETED" },
        { sceneIndex: 1, status: "COMPLETED" },
        { sceneIndex: 2, status: "GENERATING" },
        { sceneIndex: 3, status: "PENDING" },
      ],
    });
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "active", "todo", "todo"]);
    expect(steps[4].label).toBe("Scene 3 generating");
    expect(steps[6].label).toBe("Final assembly");
  });
});

describe("retry at the smallest useful level", () => {
  const scenes = [
    { id: "s1", status: "COMPLETED" as const },
    { id: "s2", status: "COMPLETED" as const },
    { id: "s3", status: "COMPLETED" as const },
    { id: "s4", status: "FAILED" as const },
  ];

  it("resets only the failed scene, keeping scenes 1-3", () => {
    const plan = computeRetryPlan({ status: "FAILED", failedStage: "GENERATION" }, scenes);
    expect(plan.nextStatus).toBe("GENERATING");
    expect(plan.resetSceneIds).toEqual(["s4"]);
    expect(plan.keepsCompletedScenes).toBe(true);
  });

  it("can target one specific failed scene", () => {
    const plan = computeRetryPlan({ status: "FAILED", failedStage: "GENERATION" }, scenes, "s4");
    expect(plan.resetSceneIds).toEqual(["s4"]);
    expect(() => computeRetryPlan({ status: "FAILED", failedStage: "GENERATION" }, scenes, "s1")).toThrow(RetryNotPossibleError);
  });

  it("retries assembly without regenerating any scene", () => {
    const plan = computeRetryPlan({ status: "FAILED", failedStage: "ASSEMBLY" }, scenes.map((s) => ({ ...s, status: "COMPLETED" as const })));
    expect(plan.nextStatus).toBe("ASSEMBLING");
    expect(plan.resetSceneIds).toEqual([]);
    expect(plan.keepsCompletedScenes).toBe(true);
  });

  it("retries plan generation and scene planning at their own stage", () => {
    expect(computeRetryPlan({ status: "FAILED", failedStage: "PLAN" }, []).nextStatus).toBe("PLAN_GENERATING");
    expect(computeRetryPlan({ status: "FAILED", failedStage: "SCENE_PLAN" }, []).nextStatus).toBe("SCENE_PLANNING");
  });

  it("refuses to retry a job that has not failed", () => {
    expect(() => computeRetryPlan({ status: "COMPLETED", failedStage: null }, scenes)).toThrow(RetryNotPossibleError);
  });
});
