/**
 * Per-job video plan operations (server-only).
 *
 * One GPT call per job, never merged. The user's edits become the current
 * plan version and are only replaced by an explicit "Regenerate plan".
 */

import "server-only";

import { getContentProvider } from "@/lib/ai";
import type { ConceptForAI, VideoRequirements } from "@/lib/ai/types";
import { MAX_SCENES_PER_VIDEO, validateClipDuration } from "@/lib/config/models";
import { platformGuidanceFor } from "@/lib/config/platforms";
import { AppError, toAppError } from "@/lib/domain/errors";
import type { JobDto } from "@/lib/domain/dto";
import { buildSceneDurations } from "@/lib/domain/planning";
import { assertTransition, type JobStatus } from "@/lib/domain/status";
import { jobRepository, type JobWithRelations } from "@/lib/db/repositories/jobs";
import { sourceRepository } from "@/lib/db/repositories/sources";
import { logger } from "@/lib/logging";
import { VideoPlanSchema, type ContentAnalysisOutput, type VideoPlanOutput } from "@/lib/validation/schemas";
import { recordLlmActual, refreshJobEstimate } from "./costService";
import { toJobDto } from "./serializers";
import { prepareSourceForAI } from "./sourceService";

export async function getJob(jobId: string): Promise<JobDto> {
  const job = await jobRepository.findById(jobId);
  if (!job) throw new AppError("That video wasn't found.", { category: "NOT_FOUND" });
  return toJobDto(job);
}

async function loadJob(jobId: string): Promise<JobWithRelations> {
  const job = await jobRepository.findById(jobId);
  if (!job) throw new AppError("That video wasn't found.", { category: "NOT_FOUND" });
  return job;
}

function conceptForAI(job: JobWithRelations): ConceptForAI {
  const c = job.concept;
  let keyTopics: string[] = [];
  try {
    keyTopics = JSON.parse(c.keyTopics) as string[];
  } catch {
    keyTopics = [];
  }
  return {
    title: c.title,
    description: c.description,
    videoAngle: c.videoAngle,
    whyThisWorks: c.whyThisWorks,
    keyTopics,
    targetAudience: c.targetAudience,
    suggestedHook: c.suggestedHook,
    suggestedFormat: c.suggestedFormat,
    estimatedDuration: c.estimatedDuration,
    additionalInstructions: c.additionalInstructions,
  };
}

export function requirementsFor(job: { requestedDuration: number; aspectRatio: string; resolution: string; videoModel: string }, sceneDurations?: number[]): VideoRequirements {
  const durations = sceneDurations ?? buildSceneDurations(job.requestedDuration, job.resolution).durations;
  return {
    targetDuration: job.requestedDuration,
    sceneDurations: durations,
    aspectRatio: job.aspectRatio,
    resolution: job.resolution,
    videoModel: job.videoModel,
  };
}

/**
 * The model is asked for a fixed scene structure; if it drifts, the plan is
 * coerced back to the requested durations so Veo always gets valid clips.
 */
export function coercePlanToStructure(plan: VideoPlanOutput, durations: number[]): VideoPlanOutput {
  const scenes = plan.scenes.slice(0, durations.length).map((scene, i) => ({
    ...scene,
    id: `scene_${i + 1}`,
    duration: durations[i],
  }));
  while (scenes.length < durations.length) {
    const i = scenes.length;
    scenes.push({
      id: `scene_${i + 1}`,
      duration: durations[i],
      title: `Scene ${i + 1}`,
      narration: "",
      visualDirection: plan.visualDirection || plan.visualStyle,
      onScreenText: null,
      transition: "cut",
      visualPrompt: plan.visualDirection || plan.visualStyle,
      camera: "medium shot",
      lighting: plan.visualStyle,
      environment: plan.visualStyle,
      characters: "",
      continuity: plan.styleBible,
    });
  }
  return { ...plan, scenes };
}

/** Generates (or regenerates) the plan for ONE job. */
export async function generatePlanForJob(jobId: string): Promise<JobDto> {
  const job = await loadJob(jobId);
  const status = job.status as JobStatus;
  assertTransition(status, "PLAN_GENERATING");

  await jobRepository.update(jobId, { status: "PLAN_GENERATING", failedStage: null, errorMessage: null, errorDetail: null });
  const provider = getContentProvider();
  const attemptNumber = await jobRepository.nextAttemptNumber({ videoJobId: jobId, kind: "VIDEO_PLAN" });
  const attempt = await jobRepository.createAttempt({
    job: { connect: { id: jobId } },
    kind: "VIDEO_PLAN",
    provider: provider.name,
    model: provider.model,
    status: "STARTED",
    attemptNumber,
  });

  const started = Date.now();
  try {
    const { source } = await prepareSourceForAI(job.batch.sourceDocumentId);
    const analysisRow = await sourceRepository.latestAnalysis(job.batch.sourceDocumentId);
    const analysis = analysisRow?.analysisJson ? (JSON.parse(analysisRow.analysisJson) as ContentAnalysisOutput) : null;
    const requirements = requirementsFor(job);

    const result = await provider.generateVideoPlan({
      source,
      analysis,
      concept: conceptForAI(job),
      userInstructions: job.userInstructions,
      requirements,
      platform: platformGuidanceFor(job.platform),
    });
    const plan = coercePlanToStructure(result.data, requirements.sceneDurations);
    const cost = await recordLlmActual("VIDEO_PLAN", result, `Video plan (v${attemptNumber})`, { videoJobId: jobId, attemptId: attempt.id });
    await jobRepository.updateAttempt(attempt.id, {
      status: "COMPLETED",
      completedAt: new Date(),
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      actualCost: cost,
    });

    await jobRepository.createPlan(jobId, {
      planJson: JSON.stringify(plan),
      title: plan.title,
      objective: plan.objective,
      targetAudience: plan.targetAudience,
      duration: plan.scenes.reduce((s, sc) => s + sc.duration, 0),
      tone: plan.tone,
      visualStyle: plan.visualStyle,
      hook: plan.hook,
      script: plan.script,
      cta: plan.cta,
      status: "DRAFT",
      userEdited: false,
      provider: result.provider,
      model: result.model,
      promptVersion: result.promptVersion,
    });
    await jobRepository.update(jobId, { status: "PLAN_READY" });
    await refreshJobEstimate({
      jobId,
      videoModel: job.videoModel,
      resolution: job.resolution,
      sceneDurations: plan.scenes.map((s) => s.duration),
      sourceChars: source.text.length,
    });
    logger.info("plan.generated", { jobId, ms: Date.now() - started, scenes: plan.scenes.length, provider: result.provider });
    return getJob(jobId);
  } catch (error) {
    const app = toAppError(error, "Video plan generation failed.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    await jobRepository.update(jobId, { status: "FAILED", failedStage: "PLAN", errorMessage: app.userMessage, errorDetail: app.technicalDetail ?? null });
    logger.error("plan.failed", { jobId, category: app.category, detail: app.technicalDetail });
    return getJob(jobId);
  }
}

/** Persists user edits as the current plan (same version, flagged userEdited). */
export async function editPlan(jobId: string, input: unknown): Promise<JobDto> {
  const job = await loadJob(jobId);
  const status = job.status as JobStatus;
  if (!["PLAN_READY", "PLAN_EDITED", "CONFIRMED"].includes(status)) {
    throw new AppError("This plan can't be edited any more because generation has started.", { category: "STATE", retryable: false });
  }
  const current = job.plans.find((p) => p.id === job.currentPlanId);
  if (!current) throw new AppError("This video has no plan yet.", { category: "STATE" });

  const parsed = VideoPlanSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("The edited plan is incomplete.", {
      category: "VALIDATION",
      technicalDetail: parsed.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    });
  }
  const plan = parsed.data;
  if (plan.scenes.length > MAX_SCENES_PER_VIDEO) {
    throw new AppError(`A video can have at most ${MAX_SCENES_PER_VIDEO} scenes.`, { category: "VALIDATION" });
  }
  for (const [i, scene] of plan.scenes.entries()) {
    const issue = validateClipDuration(job.videoModel, scene.duration);
    if (issue) throw new AppError(`Scene ${i + 1}: ${issue.message}`, { category: "VALIDATION" });
  }
  const normalised: VideoPlanOutput = {
    ...plan,
    title: plan.title.trim() || current.title,
    scenes: plan.scenes.map((s, i) => ({ ...s, id: `scene_${i + 1}` })),
  };

  await jobRepository.updatePlan(current.id, {
    planJson: JSON.stringify(normalised),
    title: normalised.title,
    objective: normalised.objective,
    targetAudience: normalised.targetAudience,
    duration: normalised.scenes.reduce((s, sc) => s + sc.duration, 0),
    tone: normalised.tone,
    visualStyle: normalised.visualStyle,
    hook: normalised.hook,
    script: normalised.script,
    cta: normalised.cta,
    userEdited: true,
    status: "DRAFT",
  });
  await jobRepository.update(jobId, { status: "PLAN_EDITED" });
  await refreshJobEstimate({
    jobId,
    videoModel: job.videoModel,
    resolution: job.resolution,
    sceneDurations: normalised.scenes.map((s) => s.duration),
    sourceChars: await sourceCharsFor(job.batch.sourceDocumentId),
  });
  return getJob(jobId);
}

async function sourceCharsFor(sourceId: string): Promise<number> {
  const row = await sourceRepository.findById(sourceId);
  return row?.condensedText?.length ?? row?.characterCount ?? 0;
}

export async function confirmJob(jobId: string): Promise<JobDto> {
  const job = await loadJob(jobId);
  const status = job.status as JobStatus;
  if (status === "CONFIRMED") return toJobDto(job);
  assertTransition(status, "CONFIRMED");
  if (!job.currentPlanId) throw new AppError("Generate a plan before confirming this video.", { category: "STATE" });
  await jobRepository.updatePlan(job.currentPlanId, { status: "CONFIRMED" });
  await jobRepository.update(jobId, { status: "CONFIRMED" });
  return getJob(jobId);
}

export async function unconfirmJob(jobId: string): Promise<JobDto> {
  const job = await loadJob(jobId);
  if (job.status !== "CONFIRMED") return toJobDto(job);
  const current = job.plans.find((p) => p.id === job.currentPlanId);
  await jobRepository.update(jobId, { status: current?.userEdited ? "PLAN_EDITED" : "PLAN_READY" });
  if (current) await jobRepository.updatePlan(current.id, { status: "DRAFT" });
  return getJob(jobId);
}
