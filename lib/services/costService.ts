/**
 * Cost recording (server-only). Estimates are recalculated; actuals are
 * append-only and come from real provider usage (LLM tokens) or the actual
 * generated clip durations (neither video provider reports billing).
 */

import "server-only";

import type { AIResult } from "@/lib/ai/types";
import { costRepository } from "@/lib/db/repositories/costs";
import { jobRepository } from "@/lib/db/repositories/jobs";
import { getPricingConfig } from "@/lib/pricing/server";
import {
  actualLlmCost,
  estimateVideoJobCost,
  estimateVeoCost,
  round2,
  type JobCostEstimate,
  type PricingConfig,
} from "@/lib/pricing/pricing";

export type CostCategory =
  | "CONTENT_ANALYSIS"
  | "CONDENSE"
  | "CONCEPTS"
  | "VIDEO_PLAN"
  | "SCENE_PLAN"
  | "VEO"
  | "TRANSCRIPTION"
  | "ASSEMBLY";

interface Scope {
  sourceDocumentId?: string;
  videoJobId?: string;
  sceneId?: string;
  attemptId?: string;
}

/** Records the real token usage of an LLM call. Skips silently when usage is unknown (demo). */
export async function recordLlmActual(category: CostCategory, result: AIResult<unknown>, label: string, scope: Scope): Promise<number | null> {
  if (!result.usage) return null;
  const cfg = getPricingConfig();
  const cost = actualLlmCost(cfg, result.usage, label);
  await costRepository.create({
    category,
    kind: "ACTUAL",
    amountUsd: cost.amountUsd,
    basis: cost.basis,
    provider: result.provider,
    model: result.model,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    attemptId: scope.attemptId,
    ...(scope.sourceDocumentId ? { source: { connect: { id: scope.sourceDocumentId } } } : {}),
    ...(scope.videoJobId ? { job: { connect: { id: scope.videoJobId } } } : {}),
    ...(scope.sceneId ? { scene: { connect: { id: scope.sceneId } } } : {}),
  });
  return cost.amountUsd;
}

export async function recordEstimate(category: CostCategory, amountUsd: number, basis: string, scope: Scope, extra: { provider?: string; model?: string; seconds?: number } = {}) {
  await costRepository.create({
    category,
    kind: "ESTIMATE",
    amountUsd,
    basis,
    provider: extra.provider,
    model: extra.model,
    seconds: extra.seconds,
    ...(scope.sourceDocumentId ? { source: { connect: { id: scope.sourceDocumentId } } } : {}),
    ...(scope.videoJobId ? { job: { connect: { id: scope.videoJobId } } } : {}),
    ...(scope.sceneId ? { scene: { connect: { id: scope.sceneId } } } : {}),
  });
}

/** Veo "actual": duration-based, because the API reports no billing figure. */
export async function recordVeoActual(input: {
  videoJobId: string;
  sceneId: string;
  attemptId?: string;
  videoModel: string;
  resolution: string;
  generatedSeconds: number;
  isDemo: boolean;
}): Promise<number> {
  const cfg = getPricingConfig();
  if (input.isDemo) {
    await costRepository.create({
      category: "VEO",
      kind: "ACTUAL",
      amountUsd: 0,
      basis: "Demo mode: placeholder clip rendered locally, no provider call",
      provider: "demo",
      model: "demo",
      seconds: input.generatedSeconds,
      attemptId: input.attemptId,
      job: { connect: { id: input.videoJobId } },
      scene: { connect: { id: input.sceneId } },
    });
    return 0;
  }
  const est = estimateVeoCost(cfg, input.videoModel, input.resolution, [input.generatedSeconds]);
  await costRepository.create({
    category: "VEO",
    kind: "ACTUAL",
    amountUsd: est.amountUsd,
    basis: `Duration-based: ${input.generatedSeconds}s generated × $${est.rate?.toFixed(2) ?? "?"}/s (${input.resolution}). Neither Veo nor Gemini Omni Flash report a billing figure, so this is recorded from the clip length.`,
    provider: "google",
    model: input.videoModel,
    seconds: input.generatedSeconds,
    attemptId: input.attemptId,
    job: { connect: { id: input.videoJobId } },
    scene: { connect: { id: input.sceneId } },
  });
  return est.amountUsd;
}

export async function recordAssemblyActual(videoJobId: string): Promise<void> {
  await costRepository.create({
    category: "ASSEMBLY",
    kind: "ACTUAL",
    amountUsd: 0,
    basis: "Local FFmpeg assembly (no API cost)",
    provider: "ffmpeg",
    job: { connect: { id: videoJobId } },
  });
}

/** Recomputes and stores the per-job estimate (and its breakdown rows). */
export async function refreshJobEstimate(input: {
  jobId: string;
  videoModel: string;
  resolution: string;
  sceneDurations: number[];
  sourceChars: number;
  cfg?: PricingConfig;
}): Promise<JobCostEstimate> {
  const cfg = input.cfg ?? getPricingConfig();
  const planningActual = await planningActualUsd(input.jobId);
  const estimate = estimateVideoJobCost(cfg, {
    videoModel: input.videoModel,
    resolution: input.resolution,
    sceneDurations: input.sceneDurations,
    sourceChars: input.sourceChars,
    planningActualUsd: planningActual,
  });
  await costRepository.replaceJobEstimates(
    input.jobId,
    estimate.lines.map((line) => ({
      category: categoryFor(line.label),
      kind: "ESTIMATE",
      amountUsd: line.amountUsd,
      basis: line.basis,
      provider: line.label === "Video generation" ? "google" : line.label === "Video assembly" ? "ffmpeg" : "openai",
      model: line.label === "Video generation" ? input.videoModel : line.label === "Video assembly" ? null : cfg.llm.model,
      seconds: line.label === "Video generation" ? estimate.veo.seconds : null,
    })),
  );
  await jobRepository.update(input.jobId, { estimatedCost: estimate.totalUsd });
  return estimate;
}

async function planningActualUsd(jobId: string): Promise<number | null> {
  const rows = await costRepository.listForJob(jobId);
  const planning = rows.filter((r) => r.kind === "ACTUAL" && (r.category === "VIDEO_PLAN" || r.category === "SCENE_PLAN"));
  if (!planning.length) return null;
  return round2(planning.reduce((s, r) => s + r.amountUsd, 0));
}

function categoryFor(label: string): CostCategory {
  switch (label) {
    case "Video generation":
      return "VEO";
    case "Video planning":
      return "VIDEO_PLAN";
    case "Scene planning":
      return "SCENE_PLAN";
    default:
      return "ASSEMBLY";
  }
}

export async function refreshJobActualTotal(jobId: string): Promise<number> {
  const total = round2(await costRepository.sumActualForJob(jobId));
  await jobRepository.update(jobId, { actualCost: total });
  return total;
}
