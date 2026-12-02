/**
 * Renders a placeholder clip for DEMO mode with FFmpeg (server-only).
 *
 * Output: an H.264 MP4 with a slowly drifting gradient, a large "DEMO" label,
 * and a soft tone, at the requested duration and dimensions. It is visibly a
 * placeholder and is never used in real mode.
 */

import "server-only";

import fs from "node:fs/promises";

import { pixelDimensions } from "@/lib/config/models";
import { runFfmpeg } from "./ffmpeg";

const PALETTES = [
  ["#c0334f", "#ff7a59"],
  ["#7a1f33", "#c0334f"],
  ["#0f766e", "#84cc16"],
  ["#b45309", "#f59e0b"],
  ["#1d4ed8", "#a855f7"],
  ["#be123c", "#fb7185"],
];

const WINDOWS_FONTS = ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf"];
const UNIX_FONTS = [
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/System/Library/Fonts/Supplemental/Arial.ttf",
  "/Library/Fonts/Arial.ttf",
];

async function findFont(): Promise<string | null> {
  for (const candidate of [...WINDOWS_FONTS, ...UNIX_FONTS]) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

function escapeDrawtext(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%");
}

function escapeFontPath(p: string): string {
  // drawtext parses ':' as an option separator; on Windows the drive colon must be escaped.
  return p.replace(/\\/g, "/").replace(/:/g, "\\:");
}

export interface DemoClipInput {
  destination: string;
  durationSeconds: number;
  aspectRatio: string;
  resolution: string;
  label: string;
  seed?: number;
}

export async function renderDemoClip(input: DemoClipInput): Promise<void> {
  const { width, height } = pixelDimensions(input.aspectRatio, input.resolution);
  const [c0, c1] = PALETTES[(input.seed ?? 0) % PALETTES.length];
  const d = Math.max(1, input.durationSeconds);
  const font = await findFont();
  const fontSize = Math.round(Math.min(width, height) / 12);

  const textFilter = font
    ? `,drawtext=fontfile='${escapeFontPath(font)}':text='${escapeDrawtext(input.label)}':fontcolor=white:fontsize=${fontSize}:x=(w-text_w)/2:y=(h-text_h)/2:shadowcolor=black@0.5:shadowx=3:shadowy=3` +
      `,drawtext=fontfile='${escapeFontPath(font)}':text='Placeholder clip - no video model called':fontcolor=white@0.85:fontsize=${Math.round(fontSize / 2.4)}:x=(w-text_w)/2:y=(h/2)+${fontSize}`
    : "";

  const video = `gradients=s=${width}x${height}:c0=${c0}:c1=${c1}:x0=0:y0=0:x1=${width}:y1=${height}:d=${d}:r=24:speed=0.02`;
  const audio = `sine=frequency=${220 + ((input.seed ?? 0) % 4) * 55}:sample_rate=48000:duration=${d}`;

  await runFfmpeg([
    "-f",
    "lavfi",
    "-i",
    video,
    "-f",
    "lavfi",
    "-i",
    audio,
    "-filter_complex",
    `[0:v]format=yuv420p${textFilter}[v];[1:a]volume=0.15,afade=t=in:d=0.4,afade=t=out:st=${Math.max(0, d - 0.6)}:d=0.6[a]`,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-t",
    String(d),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-c:a",
    "aac",
    "-b:a",
    "96k",
    "-movflags",
    "+faststart",
    input.destination,
  ]);
}
