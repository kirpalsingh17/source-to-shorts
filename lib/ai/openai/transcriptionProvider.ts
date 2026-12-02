/**
 * OpenAI speech-to-text implementation of TranscriptionProvider (server-only).
 *
 * The content model (GPT-5 mini) is never asked to transcribe audio; a
 * dedicated transcription model is used. Files over the API's 25 MB limit are
 * split into chunks with FFmpeg and transcribed sequentially.
 */

import "server-only";

import fs from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

import OpenAI from "openai";

import { getOpenAiApiKey, getTranscriptionModel } from "@/lib/config/env";
import { AppError } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";
import { probeMedia, splitAudio } from "@/lib/video/ffmpeg";
import { mapOpenAiError } from "./contentProvider";
import type { TranscriptionProvider, TranscriptionResult } from "../types";

const MAX_UPLOAD_BYTES = 24 * 1024 * 1024;
const CHUNK_SECONDS = 600;

export function createOpenAiTranscriptionProvider(): TranscriptionProvider {
  const model = getTranscriptionModel();
  return {
    name: "openai",
    model,
    async transcribe({ filePath, language }): Promise<TranscriptionResult> {
      const apiKey = getOpenAiApiKey();
      if (!apiKey) {
        throw new AppError(
          "Transcription isn't configured. Add OPENAI_API_KEY to .env.local, or use a video that has captions.",
          { category: "CONFIGURATION" },
        );
      }
      const client = new OpenAI({ apiKey, timeout: 600_000, maxRetries: 1 });

      const info = await stat(filePath);
      const probe = await probeMedia(filePath).catch(() => null);
      const durationSeconds = probe?.duration ?? null;

      const parts = info.size > MAX_UPLOAD_BYTES ? await splitAudio(filePath, CHUNK_SECONDS) : [filePath];
      const texts: string[] = [];
      let detected: string | null = null;

      for (const [index, part] of parts.entries()) {
        const started = Date.now();
        try {
          const result = await client.audio.transcriptions.create({
            file: fs.createReadStream(part),
            model,
            ...(language ? { language } : {}),
            response_format: "json",
          });
          texts.push(result.text.trim());
          const lang = (result as { language?: string }).language;
          if (lang && !detected) detected = lang;
          logger.info("transcription.chunk", {
            model,
            chunk: index + 1,
            of: parts.length,
            ms: Date.now() - started,
            file: path.basename(part),
          });
        } catch (error) {
          throw mapOpenAiError(error);
        }
      }

      return {
        text: texts.join("\n\n"),
        language: detected ?? language ?? null,
        durationSeconds,
        provider: "openai",
        model,
      };
    },
  };
}
