/**
 * Client-safe model + format configuration.
 *
 * Single source of truth for which video models exist (Gemini Omni Flash —
 * Veo is deliberately not offered here, see VIDEO_MODELS below) and which
 * duration/resolution/aspect combinations they accept. Used by the UI (to
 * disable impossible options) and re-validated by the API (never trusts the
 * client). No secrets, no environment access.
 *
 * Capabilities follow the current docs:
 * https://ai.google.dev/gemini-api/docs/omni
 */

export const CLIP_DURATIONS = [4, 6, 8, 10] as const;
export const RESOLUTIONS = ["360p", "720p", "1080p", "4k"] as const;
export const ASPECT_RATIOS = ["9:16", "16:9"] as const;
/**
 * Selectable video lengths. 4/6/8/10 are a single clip (10 is the model's own
 * max per generation). Anything longer is composed from several clips
 * stitched together (lib/domain/planning.ts greedily fills with 8 s clips
 * plus a short remainder) — still one VideoJob, one final video, just
 * assembled from more than one generated clip.
 */
export const LONG_FORM_DURATIONS = [16, 24, 32, 48, 60] as const;
export const TARGET_DURATIONS = [...CLIP_DURATIONS, ...LONG_FORM_DURATIONS] as const;

export type ClipDuration = (typeof CLIP_DURATIONS)[number];
export type Resolution = (typeof RESOLUTIONS)[number];
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

/**
 * Base chunk size (seconds) for greedily composing long-form multi-clip
 * videos (lib/domain/planning.ts) — just a convenient unit, not a resolution
 * requirement. Gemini Omni Flash has no forced resolution/duration pairing.
 */
export const PLANNING_CHUNK_SECONDS: ClipDuration = 8;

/** Hard POC limits. */
export const MAX_SCENES_PER_VIDEO = 10;
export const MIN_SCENES_PER_VIDEO = 1;
export const MAX_VIDEOS_PER_BATCH = 4;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export interface VideoModel {
  id: string;
  label: string;
  blurb: string;
  durations: readonly ClipDuration[];
  resolutions: readonly Resolution[];
  aspectRatios: readonly AspectRatio[];
  /**
   * True when the model always produces native audio with no separate switch
   * (Veo 3.1 rejects the `generateAudio` flag on the Gemini Developer API;
   * Omni Flash generates synced audio in the same pass). The UI says "Audio:
   * included" instead of offering a control that would do nothing.
   */
  nativeAudio: boolean;
  /** The {key} in PRICE_VEO_{key}_720P / _1080P (see lib/pricing/server.ts) - single source of truth for both the env-override lookup and the settings page display. */
  envKey: string;
}

/**
 * Veo is intentionally not listed here — this app only offers Gemini Omni
 * Flash. lib/ai/google/veoProvider.ts and the dispatcher in lib/ai/index.ts
 * are left in place (harmless, unreachable for any new job) purely so a
 * historical job already stored with a veo-* videoModel can still be polled
 * to completion; nothing new can ever select it.
 */
export const VIDEO_MODELS: readonly VideoModel[] = [
  {
    id: "gemini-omni-1.1-flash",
    label: "Gemini Omni Flash",
    blurb: "Google's newer model — conversational editing, native extend",
    // The real API supports 3-10 s clips at 360p/720p/1080p/4K with no
    // resolution/duration pairing requirement - any duration works at any
    // resolution.
    durations: [4, 6, 8, 10],
    resolutions: ["360p", "720p", "1080p", "4k"],
    aspectRatios: ["16:9", "9:16"],
    nativeAudio: true,
    envKey: "OMNI_FLASH",
  },
] as const;

export const DEFAULT_VIDEO_MODEL_ID = "gemini-omni-1.1-flash";

export function getVideoModel(id: string): VideoModel | undefined {
  return VIDEO_MODELS.find((m) => m.id === id);
}

export function videoModelLabel(id: string): string {
  return getVideoModel(id)?.label ?? id;
}

export interface VideoSettings {
  videoModel: string;
  aspectRatio: string;
  resolution: string;
}

export interface SettingsIssue {
  field: "videoModel" | "aspectRatio" | "resolution" | "duration";
  message: string;
}

/** Validates a model/format combination. Empty array means generatable. */
export function validateVideoSettings(settings: VideoSettings): SettingsIssue[] {
  const model = getVideoModel(settings.videoModel);
  if (!model) {
    return [{ field: "videoModel", message: "That video model isn't available." }];
  }
  const issues: SettingsIssue[] = [];
  if (!model.resolutions.includes(settings.resolution as Resolution)) {
    issues.push({
      field: "resolution",
      message: `${model.label} doesn't support ${settings.resolution}.`,
    });
  }
  if (!model.aspectRatios.includes(settings.aspectRatio as AspectRatio)) {
    issues.push({
      field: "aspectRatio",
      message: `${model.label} doesn't support a ${settings.aspectRatio} aspect ratio.`,
    });
  }
  return issues;
}

/** Validates one clip duration for a model (resolution is independent - no forced pairing). */
export function validateClipDuration(videoModel: string, duration: number): SettingsIssue | null {
  const model = getVideoModel(videoModel);
  if (!model) return { field: "videoModel", message: "That video model isn't available." };
  if (!model.durations.includes(duration as ClipDuration)) {
    return { field: "duration", message: `${model.label} only renders 4, 6, 8 or 10 second clips.` };
  }
  return null;
}

/** Long/short edge in pixels for each resolution tier, 16:9 orientation. */
const RESOLUTION_EDGES: Record<string, { long: number; short: number }> = {
  "360p": { long: 640, short: 360 },
  "720p": { long: 1280, short: 720 },
  "1080p": { long: 1920, short: 1080 },
  "4k": { long: 3840, short: 2160 },
};

/** Pixel dimensions used for demo clips and FFmpeg normalisation. */
export function pixelDimensions(aspectRatio: string, resolution: string): { width: number; height: number } {
  const { long, short } = RESOLUTION_EDGES[resolution] ?? RESOLUTION_EDGES["720p"];
  return aspectRatio === "9:16" ? { width: short, height: long } : { width: long, height: short };
}

/** Human labels for the content-side models, for the settings page. */
export const CONTENT_MODEL_NOTES: Record<string, string> = {
  "gpt-5-mini": "Fast, low-cost reasoning model with structured output support.",
  "gpt-5": "Higher quality, higher cost.",
  "gpt-5-nano": "Cheapest; lower quality plans.",
  "gpt-4o-mini-transcribe": "Speech-to-text (used only when a YouTube video has no captions).",
};
