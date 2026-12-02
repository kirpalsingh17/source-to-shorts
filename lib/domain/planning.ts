/**
 * Turns a target duration into a scene structure for Gemini Omni Flash.
 * Client-safe.
 *
 * Omni Flash renders 4, 6, 8 or 10 second clips at any resolution (no
 * forced resolution/duration pairing). The final video is the sum of the
 * assembled clips, so the planned duration can differ slightly from the
 * requested target — the UI shows both. `resolution` is accepted for call
 * sites that have it handy but no longer changes the result.
 */

import { CLIP_DURATIONS, MAX_SCENES_PER_VIDEO, PLANNING_CHUNK_SECONDS, type ClipDuration } from "@/lib/config/models";

export interface SceneStructure {
  durations: ClipDuration[];
  plannedSeconds: number;
  targetSeconds: number;
}

/**
 * Greedy 8 s fill with a 4/6 s remainder.
 *   20 -> [8, 8, 4]        30 -> [8, 8, 8, 6]
 *   40 -> [8, 8, 8, 8, 8]  60 -> [8, 8, 8, 8, 8, 8, 8, 4]
 * A remainder of 2 s is absorbed by swapping one 8 for a 6 and adding a 4
 * (8 + 2 = 6 + 4). Scene count is clamped to the POC limits.
 */
export function buildSceneDurations(targetSeconds: number, resolution?: string): SceneStructure {
  void resolution;
  const target = Math.max(4, Math.round(targetSeconds));

  // A target that's itself a valid single-clip length (e.g. picked directly
  // in the create-video form) needs no composition - just render that one clip.
  if ((CLIP_DURATIONS as readonly number[]).includes(target)) {
    return finish([target as ClipDuration], target);
  }

  const durations: ClipDuration[] = [];
  const full = Math.floor(target / PLANNING_CHUNK_SECONDS);
  let remainder = target - full * PLANNING_CHUNK_SECONDS;
  for (let i = 0; i < full; i++) durations.push(8);

  if (remainder === 2 && durations.length > 0) {
    durations[durations.length - 1] = 6;
    durations.push(4);
    remainder = 0;
  } else if (remainder > 0) {
    // Snap 1-3 -> 4, 5 -> 6 (and 7 -> 8) so short tails are still generatable.
    durations.push(remainder <= 4 ? 4 : remainder <= 6 ? 6 : 8);
  }

  while (durations.length > MAX_SCENES_PER_VIDEO) durations.pop();
  if (durations.length === 0) durations.push(4);
  return finish(durations, target);
}

function finish(durations: ClipDuration[], target: number): SceneStructure {
  return {
    durations,
    plannedSeconds: durations.reduce((a, b) => a + b, 0),
    targetSeconds: target,
  };
}

export function totalDuration(durations: readonly number[]): number {
  return durations.reduce((a, b) => a + b, 0);
}
