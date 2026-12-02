/**
 * POST /api/sources/url  { sourceType: "WORDPRESS" | "YOUTUBE", url }
 * Creates the source and extracts it (captions/article). No LLM is triggered;
 * the YouTube audio-transcription fallback is the only paid path and is
 * recorded as a cost when it runs.
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createSourceFromUrl } from "@/lib/services/sourceService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (request) => {
  const body = await readJson<{ sourceType?: string; url?: string }>(request);
  const sourceType = body.sourceType === "YOUTUBE" ? "YOUTUBE" : body.sourceType === "WORDPRESS" ? "WORDPRESS" : null;
  if (!sourceType) throw new AppError("sourceType must be WORDPRESS or YOUTUBE.", { category: "VALIDATION" });
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url) throw new AppError("Paste a URL first.", { category: "VALIDATION" });
  const source = await createSourceFromUrl({ sourceType, url });
  return ok(source, 201);
});
