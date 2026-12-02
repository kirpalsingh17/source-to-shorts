/**
 * Server-only configuration. Never import this from a client component.
 *
 * API keys are read here and nowhere else, so they can never reach the browser
 * bundle. Everything the UI needs to know about configuration is exposed via
 * `getPublicConfig()` which contains no secrets.
 */

import "server-only";

import {
  ASPECT_RATIOS,
  DEFAULT_VIDEO_MODEL_ID,
  RESOLUTIONS,
  TARGET_DURATIONS,
  getVideoModel,
  type AspectRatio,
  type Resolution,
} from "./models";

export type AiMode = "real" | "demo";

export function getAiMode(): AiMode {
  return process.env.AI_MODE?.trim().toLowerCase() === "demo" ? "demo" : "real";
}

export function isDemoMode(): boolean {
  return getAiMode() === "demo";
}

// ---- Secrets (never exposed) ----------------------------------------------

export function getOpenAiApiKey(): string | undefined {
  return process.env.OPENAI_API_KEY?.trim() || undefined;
}

export function getGoogleApiKey(): string | undefined {
  return (
    process.env.GOOGLE_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    undefined
  );
}

export function getSupadataApiKey(): string | undefined {
  return process.env.SUPADATA_API_KEY?.trim() || undefined;
}

// ---- Providers + models ----------------------------------------------------

export function getContentProviderName(): string {
  return process.env.CONTENT_AI_PROVIDER?.trim() || "openai";
}

export function getContentModel(): string {
  return process.env.CONTENT_AI_MODEL?.trim() || "gpt-5-mini";
}

/** Reasoning effort passed to GPT-5 family models. */
export function getContentReasoningEffort(): "minimal" | "low" | "medium" | "high" {
  const v = process.env.CONTENT_AI_REASONING?.trim().toLowerCase();
  return v === "minimal" || v === "medium" || v === "high" ? v : "low";
}

export function getTranscriptionProviderName(): string {
  return process.env.TRANSCRIPTION_PROVIDER?.trim() || "openai";
}

export function getTranscriptionModel(): string {
  return process.env.TRANSCRIPTION_MODEL?.trim() || "gpt-4o-mini-transcribe";
}

export function getVideoProviderName(): string {
  return process.env.VIDEO_PROVIDER?.trim() || "google";
}

export function getVideoModelId(): string {
  const fromEnv = process.env.VIDEO_MODEL?.trim();
  if (fromEnv && getVideoModel(fromEnv)) return fromEnv;
  return DEFAULT_VIDEO_MODEL_ID;
}

export function getDefaultAspectRatio(): AspectRatio {
  const v = process.env.VIDEO_DEFAULT_ASPECT_RATIO?.trim();
  return (ASPECT_RATIOS as readonly string[]).includes(v ?? "") ? (v as AspectRatio) : "9:16";
}

export function getDefaultResolution(): Resolution {
  const v = process.env.VIDEO_DEFAULT_RESOLUTION?.trim();
  return (RESOLUTIONS as readonly string[]).includes(v ?? "") ? (v as Resolution) : "720p";
}

export function getDefaultTargetDuration(): number {
  const n = Number(process.env.VIDEO_DEFAULT_TARGET_DURATION);
  return (TARGET_DURATIONS as readonly number[]).includes(n) ? n : 8;
}

/** How many Veo clips one job renders concurrently. */
export function getSceneConcurrency(): number {
  const n = Number(process.env.VEO_SCENE_CONCURRENCY);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 2;
}

/** Optional local tools for the YouTube audio fallback. */
export function getYtDlpPath(): string | undefined {
  return process.env.YT_DLP_PATH?.trim() || undefined;
}

export function getFfmpegPathOverride(): string | undefined {
  return process.env.FFMPEG_PATH?.trim() || undefined;
}

export function getFfprobePathOverride(): string | undefined {
  return process.env.FFPROBE_PATH?.trim() || undefined;
}

/** Sources longer than this (characters) are condensed before prompting. */
export function getCondenseThresholdChars(): number {
  const n = Number(process.env.CONTENT_CONDENSE_THRESHOLD_CHARS);
  return Number.isFinite(n) && n > 5000 ? n : 40_000;
}

/**
 * Hard cap on extracted source length, rejected at extraction time. ~250,000
 * tokens (at ~4 chars/token) — comfortably inside gpt-5-mini's 400,000-token
 * context window even after reserving its 128,000-token max output, so any
 * source under this cap always condenses in a single prompt with no chunking.
 */
export function getMaxSourceChars(): number {
  const n = Number(process.env.CONTENT_MAX_SOURCE_CHARS);
  return Number.isFinite(n) && n > 100_000 ? n : 1_000_000;
}

// ---- What the UI is allowed to know ----------------------------------------

export interface PublicConfig {
  aiMode: AiMode;
  contentProvider: string;
  contentModel: string;
  transcriptionProvider: string;
  transcriptionModel: string;
  videoProvider: string;
  videoModel: string;
  defaults: { aspectRatio: AspectRatio; resolution: Resolution; targetDuration: number };
  sceneConcurrency: number;
  /** Presence flags only. Never the values. */
  keys: { openai: boolean; google: boolean; supadata: boolean };
  ytDlpConfigured: boolean;
}

export function getPublicConfig(): PublicConfig {
  return {
    aiMode: getAiMode(),
    contentProvider: getContentProviderName(),
    contentModel: getContentModel(),
    transcriptionProvider: getTranscriptionProviderName(),
    transcriptionModel: getTranscriptionModel(),
    videoProvider: getVideoProviderName(),
    videoModel: getVideoModelId(),
    defaults: {
      aspectRatio: getDefaultAspectRatio(),
      resolution: getDefaultResolution(),
      targetDuration: getDefaultTargetDuration(),
    },
    sceneConcurrency: getSceneConcurrency(),
    keys: {
      openai: Boolean(getOpenAiApiKey()),
      google: Boolean(getGoogleApiKey()),
      supadata: Boolean(getSupadataApiKey()),
    },
    ytDlpConfigured: Boolean(getYtDlpPath()),
  };
}
