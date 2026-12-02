/**
 * THE core business rule:
 *   selectedConcepts = [A, B, C, D]  =>  4 VideoJobs, one concept each,
 *   each with independent status / cost / scenes / assets / error state.
 * Never one combined VideoJob or one combined final video.
 */

import { describe, expect, it } from "vitest";

import { BatchSizeError, buildVideoJobDrafts, deriveBatchStatus, summarizeBatch } from "@/lib/domain/jobs";
import type { JobStatus } from "@/lib/domain/status";

const settings = { requestedDuration: 40, aspectRatio: "9:16", resolution: "720p", videoModel: "gemini-omni-1.1-flash" };

describe("one concept -> one VideoJob", () => {
  it("creates exactly four independent jobs for four selected concepts", () => {
    const selected = [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }];
    const jobs = buildVideoJobDrafts(selected, settings);

    expect(jobs).toHaveLength(4);
    expect(new Set(jobs.map((j) => j.conceptId)).size).toBe(4);
    expect(jobs.map((j) => j.conceptId)).toEqual(["A", "B", "C", "D"]);
    expect(jobs.map((j) => j.position)).toEqual([1, 2, 3, 4]);

    // Each draft carries its own state - mutating one never touches another.
    jobs[2].userInstructions = "make it dramatic";
    jobs[2].plannedSceneDurations.pop();
    expect(jobs[0].userInstructions).toBeNull();
    expect(jobs[0].plannedSceneDurations).toHaveLength(5);
    expect(jobs[2].plannedSceneDurations).toHaveLength(4);
    for (const job of jobs) expect(job.status).toBe("DRAFT");
  });

  it("creates three jobs for three concepts and one for one", () => {
    expect(buildVideoJobDrafts([{ id: "A" }, { id: "B" }, { id: "C" }], settings)).toHaveLength(3);
    expect(buildVideoJobDrafts([{ id: "A" }], settings)).toHaveLength(1);
  });

  it("never merges: the same concept cannot appear twice in a batch", () => {
    expect(() => buildVideoJobDrafts([{ id: "A" }, { id: "A" }], settings)).toThrow(/only be turned into one video/);
  });

  it("refuses more than four or fewer than one", () => {
    expect(() => buildVideoJobDrafts([{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }, { id: "E" }], settings)).toThrow(BatchSizeError);
    expect(() => buildVideoJobDrafts([], settings)).toThrow(BatchSizeError);
  });

  it("uses the concept's own duration when asked, snapping into a scene structure", () => {
    const jobs = buildVideoJobDrafts([{ id: "A", estimatedDuration: 20 }, { id: "B", estimatedDuration: 60 }], settings, { useConceptDuration: true });
    expect(jobs[0].requestedDuration).toBe(20);
    expect(jobs[0].plannedSceneDurations).toEqual([8, 8, 4]);
    expect(jobs[1].requestedDuration).toBe(60);
    expect(jobs[1].plannedSceneDurations.reduce((a, b) => a + b, 0)).toBe(60);
  });
});

describe("batch status is derived from independent jobs", () => {
  const statuses = (list: JobStatus[]) => list.map((status) => ({ status }));

  it("reports partial success instead of a blanket failure", () => {
    const jobs = statuses(["COMPLETED", "COMPLETED", "FAILED", "COMPLETED"]);
    expect(deriveBatchStatus(jobs)).toBe("PARTIAL_SUCCESS");
    expect(summarizeBatch(jobs)).toMatchObject({ total: 4, completed: 3, failed: 1 });
  });

  it("is GENERATING while any job is still working, even if others failed", () => {
    expect(deriveBatchStatus(statuses(["COMPLETED", "FAILED", "GENERATING"]))).toBe("GENERATING");
    expect(deriveBatchStatus(statuses(["ASSEMBLING"]))).toBe("GENERATING");
  });

  it("is COMPLETED only when every job completed, FAILED only when every job failed", () => {
    expect(deriveBatchStatus(statuses(["COMPLETED", "COMPLETED"]))).toBe("COMPLETED");
    expect(deriveBatchStatus(statuses(["FAILED", "FAILED"]))).toBe("FAILED");
    expect(deriveBatchStatus(statuses(["FAILED", "CANCELLED"]))).toBe("FAILED");
  });

  it("reflects planning stages before generation", () => {
    expect(deriveBatchStatus(statuses(["DRAFT", "DRAFT"]))).toBe("DRAFT");
    expect(deriveBatchStatus(statuses(["PLAN_GENERATING", "DRAFT"]))).toBe("PLANNING");
    expect(deriveBatchStatus(statuses(["PLAN_READY", "CONFIRMED", "PLAN_EDITED"]))).toBe("PLANS_READY");
  });
});
