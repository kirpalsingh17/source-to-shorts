/**
 * Video assembly (server-only).
 *
 * IMPORTANT: assembly happens WITHIN one VideoJob. The caller passes the clips
 * of a single job, in scene order, and gets that job's final.mp4. There is no
 * code path that concatenates clips from different jobs.
 *
 * Clips are re-encoded through the concat filter so mixed resolutions, frame
 * rates or a missing audio track cannot break the join:
 *   scale/pad to the job's dimensions, 24 fps, yuv420p, AAC 48 kHz stereo.
 */

import "server-only";

import { pixelDimensions } from "@/lib/config/models";
import { AppError } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";
import { probeMedia, runFfmpeg } from "./ffmpeg";

export interface AssembleInput {
  jobId: string;
  /** Absolute clip paths in scene order. */
  clipPaths: string[];
  /** Absolute output path. */
  outputPath: string;
  aspectRatio: string;
  resolution: string;
  fps?: number;
}

export interface AssembleResult {
  outputPath: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  fileSize: number;
  clipCount: number;
}

export async function assembleClips(input: AssembleInput): Promise<AssembleResult> {
  if (input.clipPaths.length === 0) {
    throw new AppError("There are no scene clips to assemble.", { category: "ASSEMBLY", retryable: false });
  }
  const fps = input.fps ?? 24;
  const { width, height } = pixelDimensions(input.aspectRatio, input.resolution);
  const started = Date.now();

  const infos = await Promise.all(input.clipPaths.map((p) => probeMedia(p)));

  const args: string[] = [];
  const filters: string[] = [];
  let extraInputIndex = input.clipPaths.length;
  const concatInputs: string[] = [];

  for (const clip of input.clipPaths) {
    args.push("-i", clip);
  }

  input.clipPaths.forEach((_clip, i) => {
    const info = infos[i];
    if (!info.hasVideo) {
      throw new AppError(`Scene clip ${i + 1} has no video stream.`, { category: "ASSEMBLY" });
    }
    filters.push(
      `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`,
    );
    if (info.hasAudio) {
      filters.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
    } else {
      // Silent clip: synthesise silence of the same length so concat stays in sync.
      const duration = info.duration ?? 8;
      args.push("-f", "lavfi", "-t", String(duration), "-i", "anullsrc=r=48000:cl=stereo");
      filters.push(`[${extraInputIndex}:a]aformat=channel_layouts=stereo[a${i}]`);
      extraInputIndex++;
    }
    concatInputs.push(`[v${i}][a${i}]`);
  });

  filters.push(`${concatInputs.join("")}concat=n=${input.clipPaths.length}:v=1:a=1[v][a]`);

  await runFfmpeg([
    ...args,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    input.outputPath,
  ]);

  const out = await probeMedia(input.outputPath);
  logger.info("assembly.completed", {
    jobId: input.jobId,
    clips: input.clipPaths.length,
    ms: Date.now() - started,
    duration: out.duration,
    bytes: out.fileSize,
  });
  return {
    outputPath: input.outputPath,
    duration: out.duration,
    width: out.width,
    height: out.height,
    fileSize: out.fileSize,
    clipCount: input.clipPaths.length,
  };
}
