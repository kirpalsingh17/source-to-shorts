/**
 * Integration tests against a real SQLite database (tests/tmp/test.db,
 * created by tests/setup/global-setup.ts). AI_MODE=demo so no provider is
 * ever called.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/client";
import { createBatchFromSelection, getBatch } from "@/lib/services/batchService";
import { retryJob } from "@/lib/services/generationService";
import { toggleSelect } from "@/lib/services/analysisService";

async function seedSourceWithConcepts(count: number) {
  const source = await prisma.sourceDocument.create({
    data: {
      sourceType: "DOCUMENT",
      sourceName: "test.txt",
      title: "Test source",
      extractedText: "AI helps doctors detect disease earlier. ".repeat(50),
      wordCount: 350,
      characterCount: 2050,
      status: "READY",
    },
  });
  const concepts = [];
  for (let i = 0; i < count; i++) {
    concepts.push(
      await prisma.videoConcept.create({
        data: {
          sourceDocumentId: source.id,
          title: `Concept ${i + 1}`,
          description: "d",
          videoAngle: "a",
          whyThisWorks: "w",
          keyTopics: JSON.stringify(["ai"]),
          targetAudience: "everyone",
          suggestedHook: "h",
          suggestedFormat: "explainer",
          estimatedDuration: 40,
          displayOrder: i,
        },
      }),
    );
  }
  return { source, concepts };
}

describe("batch creation (SQLite)", () => {
  let sourceId: string;

  beforeAll(async () => {
    const { source, concepts } = await seedSourceWithConcepts(5);
    sourceId = source.id;
    for (const c of concepts.slice(0, 4)) await toggleSelect(c.id);
  });

  afterAll(async () => {
    await prisma.sourceDocument.delete({ where: { id: sourceId } }).catch(() => undefined);
  });

  it("refuses a fifth selection without deselecting anything", async () => {
    const fifth = await prisma.videoConcept.findFirst({ where: { sourceDocumentId: sourceId, selected: false } });
    const result = await toggleSelect(fifth!.id);
    expect(result.message).toBe("You can create up to 4 videos at a time.");
    expect(result.selectedCount).toBe(4);
    expect(await prisma.videoConcept.count({ where: { sourceDocumentId: sourceId, selected: true } })).toBe(4);
  });

  it("creates four independent VideoJobs with unique conceptIds, estimates and DRAFT status", async () => {
    const batch = await createBatchFromSelection(sourceId, { requestedDuration: 8, aspectRatio: "9:16", resolution: "720p", videoModel: "gemini-omni-1.1-flash" });
    expect(batch.jobs).toHaveLength(4);
    expect(new Set(batch.jobs.map((j) => j.concept.id)).size).toBe(4);
    expect(batch.jobs.map((j) => j.position)).toEqual([1, 2, 3, 4]);
    for (const job of batch.jobs) {
      expect(job.status).toBe("DRAFT");
      expect(job.cost.estimatedUsd).toBeGreaterThan(0);
      expect(job.scenes).toEqual([]);
      expect(job.errorMessage).toBeNull();
    }
    // Batch total is additive over independent jobs.
    expect(batch.estimatedTotalUsd).toBeCloseTo(batch.jobs.reduce((s, j) => s + (j.cost.estimatedUsd ?? 0), 0), 2);
    // Selection is consumed by the batch.
    expect(await prisma.videoConcept.count({ where: { sourceDocumentId: sourceId, selected: true } })).toBe(0);
  });
});

describe("partial success and scene-level retry (SQLite)", () => {
  let sourceId: string;
  let batchId: string;

  beforeAll(async () => {
    const { source, concepts } = await seedSourceWithConcepts(4);
    sourceId = source.id;
    for (const c of concepts) await toggleSelect(c.id);
    const batch = await createBatchFromSelection(sourceId, { requestedDuration: 6, aspectRatio: "9:16", resolution: "720p", videoModel: "gemini-omni-1.1-flash" });
    batchId = batch.id;
    const [a, b, c, d] = batch.jobs;
    await prisma.videoJob.update({ where: { id: a.id }, data: { status: "COMPLETED" } });
    await prisma.videoJob.update({ where: { id: b.id }, data: { status: "COMPLETED" } });
    await prisma.videoJob.update({ where: { id: d.id }, data: { status: "COMPLETED" } });
    // Job C: scenes 1-2 done, scene 3 failed -> job FAILED at GENERATION.
    await prisma.videoJob.update({ where: { id: c.id }, data: { status: "FAILED", failedStage: "GENERATION", errorMessage: "Scene 3 failed: boom" } });
    await prisma.videoScene.createMany({
      data: [
        { videoJobId: c.id, sceneIndex: 0, duration: 8, visualPrompt: "p1", status: "COMPLETED", veoOperationId: "demo-op:x:1" },
        { videoJobId: c.id, sceneIndex: 1, duration: 8, visualPrompt: "p2", status: "COMPLETED", veoOperationId: "demo-op:x:2" },
        { videoJobId: c.id, sceneIndex: 2, duration: 4, visualPrompt: "p3", status: "FAILED", errorMessage: "boom", veoOperationId: "demo-op:x:3" },
      ],
    });
  });

  afterAll(async () => {
    await prisma.sourceDocument.delete({ where: { id: sourceId } }).catch(() => undefined);
  });

  it("reports 3 of 4 completed as PARTIAL_SUCCESS with independent job states", async () => {
    const batch = await getBatch(batchId);
    expect(batch.status).toBe("PARTIAL_SUCCESS");
    expect(batch.summary).toMatchObject({ total: 4, completed: 3, failed: 1 });
    expect(batch.jobs.filter((j) => j.status === "COMPLETED")).toHaveLength(3);
    const failed = batch.jobs.find((j) => j.status === "FAILED")!;
    expect(failed.errorMessage).toContain("Scene 3");
    expect(failed.stages.find((s) => s.key === "scene-2")?.state).toBe("failed");
  });

  it("retrying the failed job resets only scene 3 and resumes generation", async () => {
    const before = await getBatch(batchId);
    const failed = before.jobs.find((j) => j.status === "FAILED")!;
    const failedScene = failed.scenes.find((s) => s.status === "FAILED")!;

    const after = await retryJob(failed.id, failedScene.id);
    expect(after.status).toBe("GENERATING");
    expect(after.errorMessage).toBeNull();
    const scenes = after.scenes.sort((a, b) => a.sceneIndex - b.sceneIndex);
    expect(scenes[0].status).toBe("COMPLETED");
    expect(scenes[1].status).toBe("COMPLETED");
    // Scene 3 was reset and immediately restarted by the demo provider.
    expect(["PENDING", "GENERATING"]).toContain(scenes[2].status);
    expect(scenes[2].veoOperationId).not.toBe("demo-op:x:3");
    expect(scenes[2].errorMessage).toBeNull();

    // The other jobs are untouched.
    const batch = await getBatch(batchId);
    expect(batch.jobs.filter((j) => j.status === "COMPLETED")).toHaveLength(3);
    expect(batch.status).toBe("GENERATING");
  });
});
