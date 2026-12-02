/**
 * Centralised pricing + cost estimation. Client-safe (no env access here; the
 * server applies env overrides in lib/pricing/server.ts and passes the
 * resulting PricingConfig down as a prop).
 *
 * Nothing else in the app may contain a price or a cost formula.
 *
 * Every estimate returns the amount AND a plain-language `basis` so the UI can
 * show the formula. Provider prices change: the defaults below are the rates
 * published by Google and OpenAI as last checked on PRICING_VERIFIED_ON, and
 * they are configuration, not a guarantee.
 */

export const PRICING_VERIFIED_ON = "2026-09-10";
export const GOOGLE_PRICING_URL = "https://ai.google.dev/gemini-api/docs/pricing";
export const OPENAI_PRICING_URL = "https://openai.com/api/pricing/";

export interface LlmRate {
  model: string;
  usdPerMillionInputTokens: number;
  usdPerMillionOutputTokens: number;
}

export interface PricingConfig {
  verifiedOn: string;
  /** USD per second of generated video, keyed by model id then resolution. */
  veoUsdPerSecond: Record<string, Record<string, number>>;
  llm: LlmRate;
  transcription: { model: string; usdPerMinute: number };
  /** Local FFmpeg assembly has no API cost. */
  assemblyUsd: number;
  /**
   * Expected output tokens per operation. GPT-5 models also bill hidden
   * reasoning tokens as output, so `reasoningMultiplier` inflates these.
   */
  expectedOutputTokens: {
    condenseChunk: number;
    contentAnalysis: number;
    concepts: number;
    videoPlan: number;
    scenePlan: number;
  };
  reasoningMultiplier: number;
  /** Fixed prompt overhead (instructions + schema) added to every LLM call. */
  promptOverheadTokens: number;
}

export const DEFAULT_PRICING: PricingConfig = {
  verifiedOn: PRICING_VERIFIED_ON,
  veoUsdPerSecond: {
    "veo-3.1-generate-preview": { "720p": 0.4, "1080p": 0.4 },
    "veo-3.1-fast-generate-preview": { "720p": 0.1, "1080p": 0.12 },
    "veo-3.1-lite-generate-preview": { "720p": 0.05, "1080p": 0.08 },
    // Confirmed against a Google pricing table screenshot.
    "gemini-omni-1.1-flash": { "360p": 0.03, "720p": 0.1, "1080p": 0.15, "4k": 0.3 },
  },
  llm: {
    model: "gpt-5-mini",
    usdPerMillionInputTokens: 0.25,
    usdPerMillionOutputTokens: 2.0,
  },
  transcription: { model: "gpt-4o-mini-transcribe", usdPerMinute: 0.003 },
  assemblyUsd: 0,
  expectedOutputTokens: {
    condenseChunk: 1200,
    contentAnalysis: 1800,
    concepts: 3500,
    videoPlan: 2500,
    scenePlan: 2200,
  },
  reasoningMultiplier: 1.5,
  promptOverheadTokens: 900,
};

/** Known published LLM rates so a configured model gets a sensible default. */
export const KNOWN_LLM_RATES: Record<string, Omit<LlmRate, "model">> = {
  "gpt-5-mini": { usdPerMillionInputTokens: 0.25, usdPerMillionOutputTokens: 2.0 },
  "gpt-5": { usdPerMillionInputTokens: 1.25, usdPerMillionOutputTokens: 10.0 },
  "gpt-5-nano": { usdPerMillionInputTokens: 0.05, usdPerMillionOutputTokens: 0.4 },
  "gpt-4.1-mini": { usdPerMillionInputTokens: 0.4, usdPerMillionOutputTokens: 1.6 },
};

export interface CostEstimate {
  amountUsd: number;
  basis: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

// ---- Primitives -------------------------------------------------------------

/** Rough token count: ~4 characters per token for English prose. */
export function estimateTokens(text: string | number): number {
  const chars = typeof text === "number" ? text : text.length;
  return Math.ceil(Math.max(0, chars) / 4);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function llmCost(cfg: PricingConfig, usage: TokenUsage): number {
  const { usdPerMillionInputTokens: inRate, usdPerMillionOutputTokens: outRate } = cfg.llm;
  return round4((usage.inputTokens / 1e6) * inRate + (usage.outputTokens / 1e6) * outRate);
}

function llmEstimate(
  cfg: PricingConfig,
  label: string,
  inputChars: number,
  expectedOutput: number,
): CostEstimate {
  const inputTokens = estimateTokens(inputChars) + cfg.promptOverheadTokens;
  const outputTokens = Math.ceil(expectedOutput * cfg.reasoningMultiplier);
  const amountUsd = llmCost(cfg, { inputTokens, outputTokens });
  return {
    amountUsd,
    basis:
      `${label}: ~${inputTokens.toLocaleString()} input tokens × $${cfg.llm.usdPerMillionInputTokens}/1M` +
      ` + ~${outputTokens.toLocaleString()} output tokens (incl. reasoning) × $${cfg.llm.usdPerMillionOutputTokens}/1M` +
      ` on ${cfg.llm.model}`,
  };
}

/** Actual LLM cost from reported usage — this is real usage, not a guess. */
export function actualLlmCost(cfg: PricingConfig, usage: TokenUsage, label: string): CostEstimate {
  return {
    amountUsd: llmCost(cfg, usage),
    basis:
      `${label}: ${usage.inputTokens.toLocaleString()} input tokens × $${cfg.llm.usdPerMillionInputTokens}/1M` +
      ` + ${usage.outputTokens.toLocaleString()} output tokens × $${cfg.llm.usdPerMillionOutputTokens}/1M` +
      ` (reported by provider, priced at configured ${cfg.llm.model} rate)`,
  };
}

// ---- Per-operation estimates -----------------------------------------------

/** Long sources are condensed chunk by chunk before analysis. */
export function estimateCondenseCost(cfg: PricingConfig, sourceChars: number, chunkChars: number): CostEstimate {
  const chunks = Math.max(1, Math.ceil(sourceChars / chunkChars));
  const perChunk = llmEstimate(cfg, "Condense chunk", Math.min(sourceChars, chunkChars), cfg.expectedOutputTokens.condenseChunk);
  return {
    amountUsd: round4(perChunk.amountUsd * chunks),
    basis: `${chunks} chunk(s) × (${perChunk.basis})`,
  };
}

export function estimateContentAnalysisCost(cfg: PricingConfig, promptChars: number): CostEstimate {
  return llmEstimate(cfg, "Content analysis", promptChars, cfg.expectedOutputTokens.contentAnalysis);
}

export function estimateConceptGenerationCost(cfg: PricingConfig, promptChars: number): CostEstimate {
  return llmEstimate(cfg, "Concept generation", promptChars, cfg.expectedOutputTokens.concepts);
}

export function estimateVideoPlanCost(cfg: PricingConfig, promptChars: number): CostEstimate {
  return llmEstimate(cfg, "Video plan", promptChars, cfg.expectedOutputTokens.videoPlan);
}

export function estimateScenePlanCost(cfg: PricingConfig, promptChars: number): CostEstimate {
  return llmEstimate(cfg, "Scene plan", promptChars, cfg.expectedOutputTokens.scenePlan);
}

export function estimateTranscriptionCost(cfg: PricingConfig, seconds: number): CostEstimate {
  const minutes = seconds / 60;
  return {
    amountUsd: round4(minutes * cfg.transcription.usdPerMinute),
    basis: `${minutes.toFixed(1)} min × $${cfg.transcription.usdPerMinute}/min (${cfg.transcription.model})`,
  };
}

/** Per-second Veo rate, or null when the combination isn't priced. */
export function veoRatePerSecond(cfg: PricingConfig, videoModel: string, resolution: string): number | null {
  return cfg.veoUsdPerSecond[videoModel]?.[resolution] ?? null;
}

export function estimateVeoCost(
  cfg: PricingConfig,
  videoModel: string,
  resolution: string,
  sceneDurations: readonly number[],
): CostEstimate & { seconds: number; rate: number | null } {
  const seconds = sceneDurations.reduce((a, b) => a + b, 0);
  const rate = veoRatePerSecond(cfg, videoModel, resolution);
  if (rate === null) {
    return { amountUsd: 0, seconds, rate, basis: `No configured rate for ${videoModel} at ${resolution}` };
  }
  return {
    amountUsd: round2(seconds * rate),
    seconds,
    rate,
    basis: `${sceneDurations.length} scene(s) = ${seconds} s × $${rate.toFixed(2)}/s (${resolution})`,
  };
}

// ---- Per-job and per-batch ---------------------------------------------------

export interface JobCostInput {
  videoModel: string;
  resolution: string;
  sceneDurations: readonly number[];
  /** Characters of source representation sent to the planning prompts. */
  sourceChars: number;
  /** When plan/scene-plan actuals already exist, pass them so estimates are not double counted. */
  planningActualUsd?: number | null;
}

export interface JobCostEstimate {
  veo: ReturnType<typeof estimateVeoCost>;
  videoPlan: CostEstimate;
  scenePlan: CostEstimate;
  assembly: CostEstimate;
  totalUsd: number;
  lines: { label: string; amountUsd: number; basis: string }[];
}

/**
 * Cost of ONE video job. Each job is priced on its own — the batch total is
 * the sum of these, never a generic "batch" figure.
 */
export function estimateVideoJobCost(cfg: PricingConfig, input: JobCostInput): JobCostEstimate {
  const veo = estimateVeoCost(cfg, input.videoModel, input.resolution, input.sceneDurations);
  const videoPlan = estimateVideoPlanCost(cfg, input.sourceChars);
  const scenePlan = estimateScenePlanCost(cfg, Math.min(input.sourceChars, 8000));
  const assembly: CostEstimate = { amountUsd: cfg.assemblyUsd, basis: "Local FFmpeg assembly" };
  const planningUsd =
    input.planningActualUsd != null ? input.planningActualUsd : videoPlan.amountUsd + scenePlan.amountUsd;
  const totalUsd = round2(veo.amountUsd + planningUsd + assembly.amountUsd);
  return {
    veo,
    videoPlan,
    scenePlan,
    assembly,
    totalUsd,
    lines: [
      { label: "Video generation", amountUsd: veo.amountUsd, basis: veo.basis },
      { label: "Video planning", amountUsd: videoPlan.amountUsd, basis: videoPlan.basis },
      { label: "Scene planning", amountUsd: scenePlan.amountUsd, basis: scenePlan.basis },
      { label: "Video assembly", amountUsd: assembly.amountUsd, basis: assembly.basis },
    ],
  };
}

export interface BatchCostEstimate {
  perJob: JobCostEstimate[];
  totalUsd: number;
  totalVeoSeconds: number;
  totalScenes: number;
}

/** Additive: sum of independent per-job estimates. */
export function estimateBatchCost(cfg: PricingConfig, jobs: readonly JobCostInput[]): BatchCostEstimate {
  const perJob = jobs.map((job) => estimateVideoJobCost(cfg, job));
  return {
    perJob,
    totalUsd: round2(perJob.reduce((sum, job) => sum + job.totalUsd, 0)),
    totalVeoSeconds: perJob.reduce((sum, job) => sum + job.veo.seconds, 0),
    totalScenes: jobs.reduce((sum, job) => sum + job.sceneDurations.length, 0),
  };
}

// ---- Formatting -------------------------------------------------------------

export function formatUsd(amount: number | null | undefined, opts: { approx?: boolean } = {}): string {
  if (amount == null || !Number.isFinite(amount)) return "—";
  const abs = Math.abs(amount);
  const digits = abs > 0 && abs < 0.01 ? 4 : 2;
  const sign = amount < 0 ? "-" : "";
  return `${opts.approx ? "~" : ""}${sign}$${abs.toFixed(digits)}`;
}

export function formatRate(rate: number): string {
  return `$${rate.toFixed(2)}/sec`;
}
