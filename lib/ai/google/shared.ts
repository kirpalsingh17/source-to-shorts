/**
 * Shared plumbing for both Google video providers (server-only): the Veo
 * long-running-operation provider and the Gemini Omni Flash Interactions
 * provider. Both hit the same Gemini Developer API key and fail in the same
 * ways (auth, quota, permission, safety, malformed request), so the client
 * construction and HTTP-status error mapping live here once.
 */

import "server-only";

import { GoogleGenAI } from "@google/genai";

import { getGoogleApiKey } from "@/lib/config/env";
import { AppError, sanitizeDetail } from "@/lib/domain/errors";

export function getGoogleClient(): GoogleGenAI {
  const apiKey = getGoogleApiKey();
  if (!apiKey) {
    throw new AppError(
      "The video service isn't configured. Add GOOGLE_API_KEY to .env.local and restart the dev server (or set AI_MODE=demo).",
      { category: "CONFIGURATION" },
    );
  }
  // Omni Flash generations now run as a single synchronous request (see
  // omniFlashProvider.ts) that can legitimately take a couple of minutes for
  // long/high-res clips - keep the SDK from cutting it off.
  return new GoogleGenAI({ apiKey, httpOptions: { timeout: 10 * 60 * 1000 } });
}

function extractApiMessage(raw: string): string | null {
  let message = raw;
  try {
    const start = raw.indexOf("{");
    if (start !== -1) {
      const parsed = JSON.parse(raw.slice(start)) as { error?: { message?: unknown } };
      if (typeof parsed.error?.message === "string") message = parsed.error.message;
    }
  } catch {
    // not JSON
  }
  const cleaned = sanitizeDetail(message, 300);
  return cleaned.length ? cleaned : null;
}

export function mapGoogleVideoError(error: unknown, fallback?: string): AppError {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  const detail = extractApiMessage(raw) ?? undefined;

  if (lower.includes("api key") || lower.includes("api_key") || lower.includes("401") || lower.includes("unauthenticated")) {
    return new AppError("Google rejected the configured API key. Check GOOGLE_API_KEY in .env.local.", {
      category: "CONFIGURATION",
      technicalDetail: detail,
      cause: error,
    });
  }
  if (lower.includes("429") || lower.includes("quota") || lower.includes("resource_exhausted")) {
    return new AppError("The video model is rate limited or out of quota right now. Wait a moment and retry this scene.", {
      category: "RATE_LIMIT",
      technicalDetail: detail,
      cause: error,
    });
  }
  if (lower.includes("permission") || lower.includes("403")) {
    return new AppError("This Google account doesn't have access to the selected video model.", {
      category: "CONFIGURATION",
      technicalDetail: detail,
      cause: error,
    });
  }
  if (lower.includes("safety") || lower.includes("blocked") || lower.includes("prohibited")) {
    return new AppError("The video model blocked this scene for safety reasons. Edit the scene description and retry.", {
      category: "PROVIDER",
      technicalDetail: detail,
      cause: error,
      retryable: false,
    });
  }
  if (lower.includes("use case is currently not supported")) {
    return new AppError("Google hasn't enabled this capability on the Gemini Developer API. Nothing was generated or charged.", {
      category: "PROVIDER",
      technicalDetail: detail,
      cause: error,
      retryable: false,
    });
  }
  if (lower.includes("400") || lower.includes("invalid_argument") || lower.includes("invalid value")) {
    // Same request, same rejection - retrying without changing anything never helps.
    return new AppError(
      detail
        ? `The video model rejected this generation: ${detail}`
        : "The video model rejected this generation because the selected settings are not supported together.",
      { category: "PROVIDER", technicalDetail: detail, cause: error, retryable: false },
    );
  }
  return new AppError(fallback ?? "The video generation request failed. Please retry this scene.", {
    category: "PROVIDER",
    technicalDetail: detail,
    cause: error,
  });
}
