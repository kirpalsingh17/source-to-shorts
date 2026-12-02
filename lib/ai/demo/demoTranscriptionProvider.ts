/**
 * DEMO implementation of TranscriptionProvider. Returns a clearly labelled
 * placeholder transcript so the YouTube fallback path can be exercised
 * without any paid API.
 */

import "server-only";

import path from "node:path";

import type { TranscriptionProvider, TranscriptionResult } from "../types";

export function createDemoTranscriptionProvider(): TranscriptionProvider {
  return {
    name: "demo",
    model: "demo-transcribe-v1",
    async transcribe({ filePath }): Promise<TranscriptionResult> {
      const name = path.basename(filePath);
      return {
        text:
          `[DEMO TRANSCRIPT for ${name}] This is placeholder transcript text produced in demo mode. ` +
          `In real mode the audio would be sent to the configured speech-to-text model. ` +
          `The demo transcript talks about how teams turn long-form content into short videos, why one idea per video works better than many, ` +
          `and how planning scenes before generating clips keeps costs predictable. It mentions that 40 seconds is a common target length, ` +
          `that 8 second clips are the most cost efficient, and that reviewing a plan before rendering avoids wasted generations.`,
        language: "en",
        durationSeconds: 120,
        provider: "demo",
        model: "demo-transcribe-v1",
      };
    },
  };
}
