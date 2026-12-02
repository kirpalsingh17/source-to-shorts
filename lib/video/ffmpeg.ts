/**
 * Thin FFmpeg/FFprobe wrapper (server-only).
 *
 * Binary resolution order: FFMPEG_PATH / FFPROBE_PATH env -> ffmpeg-static /
 * ffprobe-static packages -> "ffmpeg" / "ffprobe" on PATH.
 */

import "server-only";

import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

// Both packages are listed in next.config.ts serverExternalPackages so they
// are required from node_modules at runtime (their paths depend on __dirname).
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";

import { getFfmpegPathOverride, getFfprobePathOverride } from "@/lib/config/env";
import { AppError, sanitizeDetail } from "@/lib/domain/errors";

export function ffmpegBinary(): string {
  return getFfmpegPathOverride() ?? (typeof ffmpegStatic === "string" && ffmpegStatic ? ffmpegStatic : "ffmpeg");
}

export function ffprobeBinary(): string {
  return getFfprobePathOverride() ?? (ffprobeStatic?.path ? ffprobeStatic.path : "ffprobe");
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

function run(binary: string, args: string[], timeoutMs = 10 * 60 * 1000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(
      binary,
      args,
      { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const tail = String(stderr ?? "").split(/\r?\n/).filter(Boolean).slice(-6).join(" | ");
          reject(
            new AppError("FFmpeg failed while processing video.", {
              category: "ASSEMBLY",
              technicalDetail: sanitizeDetail(`${error.message} :: ${tail}`, 700),
              cause: error,
            }),
          );
          return;
        }
        resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
      },
    );
  });
}

export function runFfmpeg(args: string[], timeoutMs?: number): Promise<RunResult> {
  return run(ffmpegBinary(), ["-hide_banner", "-loglevel", "error", "-y", ...args], timeoutMs);
}

export interface MediaInfo {
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  hasVideo: boolean;
  fileSize: number;
}

/** Reads duration, dimensions and stream presence with ffprobe. */
export async function probeMedia(filePath: string): Promise<MediaInfo> {
  const { stdout } = await run(ffprobeBinary(), [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string; size?: string };
    streams?: { codec_type?: string; width?: number; height?: number }[];
  };
  const video = parsed.streams?.find((s) => s.codec_type === "video");
  const audio = parsed.streams?.find((s) => s.codec_type === "audio");
  const stat = await fs.stat(filePath);
  const duration = parsed.format?.duration ? Number(parsed.format.duration) : null;
  return {
    duration: duration !== null && Number.isFinite(duration) ? Math.round(duration * 100) / 100 : null,
    width: video?.width ?? null,
    height: video?.height ?? null,
    hasAudio: Boolean(audio),
    hasVideo: Boolean(video),
    fileSize: stat.size,
  };
}

/** Splits an audio file into fixed-length chunks (used for large transcriptions). */
export async function splitAudio(filePath: string, chunkSeconds: number): Promise<string[]> {
  const dir = path.join(path.dirname(filePath), `${path.basename(filePath, path.extname(filePath))}-chunks`);
  await fs.mkdir(dir, { recursive: true });
  const pattern = path.join(dir, "chunk-%03d.m4a");
  await runFfmpeg(["-i", filePath, "-vn", "-c:a", "aac", "-b:a", "64k", "-f", "segment", "-segment_time", String(chunkSeconds), pattern]);
  const files = (await fs.readdir(dir)).filter((f) => f.startsWith("chunk-")).sort();
  return files.map((f) => path.join(dir, f));
}

/** Grabs one frame from a video as a JPEG — used to re-seed a fresh image-to-video generation when a video needs a different length/format than its source (Omni Flash's edit mode can't change those, see directGenerationService.ts). */
export async function extractFrame(inputPath: string, outputPath: string, atSeconds = 0): Promise<void> {
  await runFfmpeg(["-ss", String(atSeconds), "-i", inputPath, "-frames:v", "1", "-q:v", "2", outputPath]);
}

/** Checks that FFmpeg is runnable; used by the settings page and assembly. */
export async function ffmpegAvailable(): Promise<{ ok: boolean; version: string | null; binary: string }> {
  const binary = ffmpegBinary();
  try {
    const { stdout } = await run(binary, ["-version"], 20_000);
    return { ok: true, version: stdout.split(/\r?\n/)[0] ?? null, binary };
  } catch {
    return { ok: false, version: null, binary };
  }
}
