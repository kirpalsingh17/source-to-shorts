/**
 * Platform presets. Client-safe (no env access) — used by the UI to pick a
 * sensible aspect ratio/resolution, and by the AI prompts (server-side) to
 * write in that platform's voice instead of a generic one.
 *
 * Veo only renders 9:16 or 16:9 (no 1:1), so every preset maps to one of
 * those two — this is a sensible default per platform, not a hard rule: the
 * user can still change format/resolution manually after picking one.
 *
 * "general" is the no-op preset: picking it leaves whatever format is
 * already selected untouched and adds no platform-specific guidance to the
 * prompt.
 */

import type { AspectRatio, Resolution } from "./models";

export interface PlatformPreset {
  id: string;
  label: string;
  aspectRatio: AspectRatio;
  resolution: Resolution;
  /** Short tone/style instruction sent to the AI, verbatim, in its own labelled prompt section. */
  guidance: string;
}

export const GENERAL_PLATFORM_ID = "general";

export const PLATFORM_PRESETS: readonly PlatformPreset[] = [
  { id: GENERAL_PLATFORM_ID, label: "General / no specific platform", aspectRatio: "9:16", resolution: "720p", guidance: "" },
  {
    id: "instagram_reels",
    label: "Instagram Reels",
    aspectRatio: "9:16",
    resolution: "720p",
    guidance: "Energetic and trend-forward. Hook must land in the first 2 seconds. Casual, fast-paced, made to be watched on a phone scrolling quickly.",
  },
  {
    id: "youtube_shorts",
    label: "YouTube Shorts",
    aspectRatio: "9:16",
    resolution: "720p",
    guidance: "Punchy hook that promises a clear payoff. Slightly more informative and less meme-driven than Instagram Reels, still fast-paced.",
  },
  {
    id: "youtube",
    label: "YouTube (standard)",
    aspectRatio: "16:9",
    resolution: "1080p",
    guidance: "Polished and explanatory. Can open a touch slower than short-form, but still needs a strong first line to stop the scroll/skip.",
  },
  {
    id: "facebook",
    label: "Facebook",
    aspectRatio: "9:16",
    resolution: "720p",
    guidance: "Warm and conversational, for a broad and somewhat older audience than Instagram/TikTok. Clear pacing that reads well even muted with captions.",
  },
  {
    id: "twitter",
    label: "X (Twitter)",
    aspectRatio: "16:9",
    resolution: "720p",
    guidance: "Concise and direct. Assume it is watched muted at first inside a fast-scrolling feed. Get to the point immediately, no slow build-up.",
  },
  {
    id: "bluesky",
    label: "Bluesky",
    aspectRatio: "16:9",
    resolution: "720p",
    guidance: "Brief, straightforward and informative. Low-hype, community tone — avoid overproduced marketing language.",
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    aspectRatio: "16:9",
    resolution: "1080p",
    guidance: "Professional and credible. Lead with the insight or takeaway. Avoid slang, memes or an overly casual tone.",
  },
] as const;

export function getPlatformPreset(id: string | null | undefined): PlatformPreset | null {
  if (!id) return null;
  return PLATFORM_PRESETS.find((p) => p.id === id) ?? null;
}

/** The subset of a preset relevant to AI prompting — null for "general" (no override). */
export function platformGuidanceFor(id: string | null | undefined): { label: string; guidance: string } | null {
  const preset = getPlatformPreset(id);
  if (!preset || preset.id === GENERAL_PLATFORM_ID) return null;
  return { label: preset.label, guidance: preset.guidance };
}

export function platformLabel(id: string | null | undefined): string {
  return getPlatformPreset(id)?.label ?? "General";
}
