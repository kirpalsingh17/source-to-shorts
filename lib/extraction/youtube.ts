/**
 * YouTube extraction (server-only).
 *
 * Order of attempts:
 *   1. Captions via Supadata (only if SUPADATA_API_KEY is set)
 *   2. Captions via YouTube's public transcript endpoint (`youtube-transcript`)
 *   3. Audio download with yt-dlp (if installed) + the configured
 *      TranscriptionProvider (a dedicated speech-to-text model — the content
 *      LLM is never asked to transcribe audio)
 *
 * Each step is isolated so a provider can be swapped or removed. When nothing
 * works, the error says exactly which options were tried and what is missing.
 */

import "server-only";

import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

import { getTranscriptionProvider } from "@/lib/ai";
import type { TranscriptionResult } from "@/lib/ai/types";
import { getSupadataApiKey, getYtDlpPath } from "@/lib/config/env";
import { AppError, sanitizeDetail } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";
import { ffmpegBinary } from "@/lib/video/ffmpeg";
import { tempDirectory } from "@/lib/video/storage";
import { normalizeContent, type NormalizedContent } from "./normalize";
import { FETCH_HEADERS, fetchWithTimeout, parsePublicUrl } from "./url";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeVideoId(rawUrl: string): string {
  const url = parsePublicUrl(rawUrl);
  const host = url.hostname.replace(/^www\.|^m\.|^music\./, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const m = /^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/.exec(url.pathname);
      id = m?.[1] ?? null;
    }
  }
  if (!id || !VIDEO_ID.test(id)) {
    throw new AppError("That doesn't look like a YouTube video link. Paste a youtube.com/watch or youtu.be URL.", {
      category: "VALIDATION",
    });
  }
  return id;
}

interface VideoMeta {
  title: string | null;
  author: string | null;
}

async function fetchMeta(videoId: string): Promise<VideoMeta> {
  try {
    const res = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { headers: { ...FETCH_HEADERS, accept: "application/json" } },
      10_000,
    );
    if (!res.ok) return { title: null, author: null };
    const json = (await res.json()) as { title?: string; author_name?: string };
    return { title: json.title?.trim() || null, author: json.author_name?.trim() || null };
  } catch {
    return { title: null, author: null };
  }
}

interface CaptionResult {
  text: string;
  language: string | null;
  method: string;
}

async function captionsViaSupadata(videoId: string): Promise<CaptionResult | null> {
  const key = getSupadataApiKey();
  if (!key) return null;
  try {
    const res = await fetchWithTimeout(
      `https://api.supadata.ai/v1/youtube/transcript?videoId=${videoId}&text=true`,
      { headers: { "x-api-key": key, accept: "application/json" } },
      20_000,
    );
    if (!res.ok) {
      logger.warn("youtube.supadata.http", { videoId, status: res.status });
      return null;
    }
    const json = (await res.json()) as { content?: string | { text: string }[]; lang?: string };
    const text = typeof json.content === "string" ? json.content : (json.content ?? []).map((c) => c.text).join(" ");
    if (!text || text.trim().length < 100) return null;
    return { text, language: json.lang ?? null, method: "supadata-captions" };
  } catch (error) {
    logger.warn("youtube.supadata.failed", { videoId, detail: sanitizeDetail(error, 160) });
    return null;
  }
}

async function captionsViaYoutubeTranscript(videoId: string): Promise<CaptionResult | null> {
  try {
    const { YoutubeTranscript } = await import("youtube-transcript");
    // Prefer English, then whatever the video offers by default.
    let items = await YoutubeTranscript.fetchTranscript(videoId, { lang: "en" }).catch(() => null);
    if (!items?.length) items = await YoutubeTranscript.fetchTranscript(videoId);
    if (!items?.length) return null;
    const text = items
      .map((i) => decodeEntities(i.text))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < 100) return null;
    return { text, language: items[0]?.lang ?? null, method: "youtube-captions" };
  } catch (error) {
    logger.warn("youtube.captions.failed", { videoId, detail: sanitizeDetail(error, 160) });
    return null;
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;#39;|&#39;/g, "'")
    .replace(/&amp;quot;|&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function findYtDlp(): Promise<string | null> {
  const candidates = [getYtDlpPath(), "yt-dlp"].filter(Boolean) as string[];
  for (const bin of candidates) {
    const ok = await new Promise<boolean>((resolve) => {
      execFile(bin, ["--version"], { timeout: 10_000, windowsHide: true }, (error) => resolve(!error));
    });
    if (ok) return bin;
  }
  return null;
}

async function downloadAudio(ytdlp: string, videoId: string): Promise<string> {
  const dir = await tempDirectory("yt-audio");
  const output = path.join(dir, "audio.%(ext)s");
  await new Promise<void>((resolve, reject) => {
    execFile(
      ytdlp,
      [
        "-f",
        "bestaudio/best",
        "-x",
        "--audio-format",
        "m4a",
        "--audio-quality",
        "5",
        "--ffmpeg-location",
        path.dirname(ffmpegBinary()),
        "--no-playlist",
        "-o",
        output,
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      { timeout: 10 * 60 * 1000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        if (error) {
          reject(
            new AppError("yt-dlp couldn't download the audio for this video.", {
              category: "EXTRACTION",
              technicalDetail: sanitizeDetail(String(stderr).split(/\r?\n/).filter(Boolean).slice(-3).join(" | "), 300),
              cause: error,
            }),
          );
          return;
        }
        resolve();
      },
    );
  });
  const files = await fs.readdir(dir);
  const audio = files.find((f) => f.startsWith("audio."));
  if (!audio) throw new AppError("yt-dlp finished but no audio file was produced.", { category: "EXTRACTION" });
  return path.join(dir, audio);
}

export interface YouTubeExtraction {
  content: NormalizedContent;
  /** Present only when the audio-transcription fallback was used (it costs money). */
  transcription: TranscriptionResult | null;
}

export async function extractYouTube(rawUrl: string): Promise<YouTubeExtraction> {
  const videoId = parseYouTubeVideoId(rawUrl);
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const meta = await fetchMeta(videoId);
  const tried: string[] = [];

  const supadata = await captionsViaSupadata(videoId);
  if (supadata) return { content: build(supadata, meta, videoId, canonicalUrl), transcription: null };
  tried.push(getSupadataApiKey() ? "Supadata captions" : "Supadata (no SUPADATA_API_KEY)");

  const captions = await captionsViaYoutubeTranscript(videoId);
  if (captions) return { content: build(captions, meta, videoId, canonicalUrl), transcription: null };
  tried.push("YouTube captions");

  const ytdlp = await findYtDlp();
  if (!ytdlp) {
    tried.push("audio transcription (yt-dlp not installed)");
    throw new AppError(
      "This video has no usable captions, and audio transcription needs yt-dlp. Install yt-dlp (or set YT_DLP_PATH) and retry, or use a video with captions.",
      { category: "TRANSCRIPTION", technicalDetail: `Tried: ${tried.join(", ")}`, retryable: true },
    );
  }

  const audioPath = await downloadAudio(ytdlp, videoId);
  try {
    const transcriber = getTranscriptionProvider();
    const transcription = await transcriber.transcribe({ filePath: audioPath });
    if (transcription.text.trim().length < 100) {
      throw new AppError("Transcription returned almost no text for this video.", { category: "TRANSCRIPTION" });
    }
    return {
      content: build(
        { text: transcription.text, language: transcription.language, method: `transcription:${transcriber.name}` },
        meta,
        videoId,
        canonicalUrl,
      ),
      transcription,
    };
  } finally {
    await fs.rm(path.dirname(audioPath), { recursive: true, force: true }).catch(() => undefined);
  }
}

function build(captions: CaptionResult, meta: VideoMeta, videoId: string, url: string): NormalizedContent {
  return normalizeContent({
    sourceType: "YOUTUBE",
    sourceName: meta.title ?? `YouTube video ${videoId}`,
    sourceUrl: url,
    title: meta.title,
    author: meta.author,
    text: captions.text,
    language: captions.language,
    extractionMethod: captions.method,
  });
}
