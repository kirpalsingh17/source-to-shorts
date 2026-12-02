/**
 * Demo data seed. Run with:  npm run db:seed
 *
 * Creates a clearly labelled demo source ("Community Garden Guide"), its analysis,
 * eight concepts and one batch of three videos in three different states:
 *   Video 1 COMPLETED  (placeholder clips rendered + assembled with FFmpeg)
 *   Video 2 GENERATING (scene 1 done, scene 2 in flight, scene 3 waiting)
 *   Video 3 FAILED     (scene 2 failed - retry works)
 *
 * It drives the REAL services in demo mode, so no provider is called and
 * nothing is charged. Re-running replaces the previous demo data.
 */

process.env.AI_MODE = "demo";

import { readFileSync } from "node:fs";
import { prisma } from "../lib/db/client";
import { toggleSelect } from "../lib/services/analysisService";
import { createBatchFromSelection, generatePlansForBatch, syncBatchStatus } from "../lib/services/batchService";
import { advanceJob, startJob } from "../lib/services/generationService";
import { confirmJob } from "../lib/services/planService";
import { removeJobDirectory } from "../lib/video/storage";
import { getContentProvider } from "../lib/ai";

const DEMO_TITLE = "Community Garden Guide (demo)";

const DEMO_TEXT = readFileSync(new URL("../examples/community-garden-guide.md", import.meta.url), "utf8").trim();

async function removePreviousDemo() {
  const previous = await prisma.sourceDocument.findMany({ where: { isDemo: true, title: DEMO_TITLE }, select: { id: true } });
  for (const source of previous) {
    const jobs = await prisma.videoJob.findMany({ where: { batch: { sourceDocumentId: source.id } }, select: { id: true } });
    for (const job of jobs) await removeJobDirectory(job.id).catch(() => undefined);
    await prisma.sourceDocument.delete({ where: { id: source.id } });
  }
  if (previous.length) console.log(`Removed ${previous.length} previous demo source(s).`);
}

async function waitFor(jobId: string, predicate: (job: Awaited<ReturnType<typeof advanceJob>>) => boolean, maxMs = 90_000) {
  const started = Date.now();
  for (;;) {
    const job = await advanceJob(jobId);
    if (predicate(job)) return job;
    if (Date.now() - started > maxMs) throw new Error(`Timed out waiting for job ${jobId}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}

async function main() {
  await removePreviousDemo();

  const source = await prisma.sourceDocument.create({
    data: {
      sourceType: "DOCUMENT",
      sourceName: "community-garden-guide.md",
      originalFileName: "community-garden-guide.md",
      title: DEMO_TITLE,
      author: "Demo author",
      extractedText: DEMO_TEXT,
      extractionMethod: "markdown",
      language: "en",
      wordCount: DEMO_TEXT.split(/\s+/).length,
      characterCount: DEMO_TEXT.length,
      status: "READY",
      isDemo: true,
    },
  });
  console.log(`Source created: ${source.id}`);

  const provider = getContentProvider();
  const sourceForAI = { title: DEMO_TITLE, sourceType: "DOCUMENT", author: "Demo author", text: DEMO_TEXT, wasCondensed: false };
  const analysis = await provider.analyzeContent({ source: sourceForAI });
  const analysisRow = await prisma.contentAnalysis.create({
    data: {
      sourceDocumentId: source.id,
      status: "READY",
      summary: analysis.data.summary,
      keyTopics: JSON.stringify(analysis.data.majorTopics),
      themes: JSON.stringify(analysis.data.recurringThemes),
      facts: JSON.stringify(analysis.data.importantFacts),
      audienceInsights: JSON.stringify(analysis.data.audienceOpportunities),
      analysisJson: JSON.stringify(analysis.data),
      provider: analysis.provider,
      model: analysis.model,
      promptVersion: analysis.promptVersion,
    },
  });

  const concepts = await provider.generateConcepts({ source: sourceForAI, analysis: analysis.data });
  const conceptRows = [];
  for (const [i, c] of concepts.data.concepts.entries()) {
    conceptRows.push(
      await prisma.videoConcept.create({
        data: {
          sourceDocumentId: source.id,
          analysisId: analysisRow.id,
          title: c.title,
          description: c.shortDescription,
          videoAngle: c.videoAngle,
          whyThisWorks: c.whyThisWorks,
          keyTopics: JSON.stringify(c.keyTopics),
          targetAudience: c.targetAudience,
          suggestedHook: c.suggestedHook,
          suggestedFormat: c.suggestedFormat,
          estimatedDuration: c.estimatedDurationSeconds,
          displayOrder: i,
          promptVersion: concepts.promptVersion,
        },
      }),
    );
  }
  console.log(`Concepts created: ${conceptRows.length}`);

  for (const c of conceptRows.slice(0, 3)) await toggleSelect(c.id);
  const batch = await createBatchFromSelection(source.id, { requestedDuration: 24, aspectRatio: "9:16", resolution: "720p" });
  console.log(`Batch created: ${batch.id} with ${batch.jobs.length} jobs`);

  await generatePlansForBatch(batch.id);
  const [job1, job2, job3] = (await prisma.videoJob.findMany({ where: { batchId: batch.id }, orderBy: { position: "asc" } })).map((j) => j.id);
  for (const id of [job1, job2, job3]) await confirmJob(id);

  // Video 1: run the whole pipeline (placeholder clips + assembly).
  console.log("Video 1: generating placeholder clips and assembling (about 30 s)...");
  await startJob(job1);
  const done = await waitFor(job1, (j) => j.status === "COMPLETED" || j.status === "FAILED");
  console.log(`Video 1: ${done.status}`);

  // Video 2: leave mid-flight (scene 1 done, scene 2 generating).
  console.log("Video 2: starting and leaving it mid-generation...");
  await startJob(job2);
  await waitFor(job2, (j) => j.scenes.some((s) => s.status === "COMPLETED"));
  console.log("Video 2: GENERATING (scene 1 done)");

  // Video 3: fail scene 2 deliberately so retry can be demonstrated.
  console.log("Video 3: starting and failing scene 2 deliberately...");
  await startJob(job3);
  await waitFor(job3, (j) => j.scenes.some((s) => s.status === "COMPLETED"));
  const scenes = await prisma.videoScene.findMany({ where: { videoJobId: job3 }, orderBy: { sceneIndex: "asc" } });
  const second = scenes[1];
  await prisma.videoScene.update({
    where: { id: second.id },
    data: { status: "FAILED", errorMessage: "Veo blocked this scene for safety reasons (demo failure). Edit the scene description and retry.", errorDetail: "DEMO: simulated RAI filter on scene 2" },
  });
  await prisma.videoJob.update({
    where: { id: job3 },
    data: { status: "FAILED", failedStage: "GENERATION", errorMessage: "Scene 2 failed: Veo blocked this scene for safety reasons (demo failure).", errorDetail: "DEMO: simulated RAI filter on scene 2" },
  });
  await syncBatchStatus(batch.id);
  console.log("Video 3: FAILED (scene 2)");

  console.log(`\nDemo ready. Open http://localhost:3000/batches/${batch.id}/results`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
