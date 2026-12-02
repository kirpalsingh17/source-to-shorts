/**
 * Source workflow (server-only): create -> extract -> READY | FAILED.
 *
 * Extraction is free (local parsing / public captions) EXCEPT the YouTube
 * audio-transcription fallback, which is recorded as an actual cost.
 * Nothing here triggers content analysis - that is a separate explicit action.
 */

import "server-only";

import { getContentProvider } from "@/lib/ai";
import type { SourceForAI } from "@/lib/ai/types";
import { getCondenseThresholdChars, getMaxSourceChars } from "@/lib/config/env";
import { AppError, toAppError } from "@/lib/domain/errors";
import type { SourceDto } from "@/lib/domain/dto";
import { sourceRepository } from "@/lib/db/repositories/sources";
import { jobRepository } from "@/lib/db/repositories/jobs";
import { extractDocument } from "@/lib/extraction/document";
import type { NormalizedContent, SourceType } from "@/lib/extraction/normalize";
import { extractWordPress } from "@/lib/extraction/wordpress";
import { extractYouTube } from "@/lib/extraction/youtube";
import { logger } from "@/lib/logging";
import { getPricingConfig } from "@/lib/pricing/server";
import { estimateTranscriptionCost } from "@/lib/pricing/pricing";
import { costRepository } from "@/lib/db/repositories/costs";
import { removeJobDirectory } from "@/lib/video/storage";
import { prisma } from "@/lib/db/client";
import { recordLlmActual } from "./costService";
import { toSourceDto } from "./serializers";

export async function getSource(id: string): Promise<SourceDto> {
  const row = await sourceRepository.findWithAnalysis(id);
  if (!row) throw new AppError("That source wasn't found.", { category: "NOT_FOUND" });
  return toSourceDto(row);
}

export async function createSourceFromUpload(input: { buffer: Buffer; fileName: string }): Promise<SourceDto> {
  const row = await sourceRepository.create({
    sourceType: "DOCUMENT",
    sourceName: input.fileName.slice(0, 180),
    originalFileName: input.fileName.slice(0, 180),
    status: "EXTRACTING",
  });
  try {
    const content = await extractDocument(input);
    await applyExtraction(row.id, content);
  } catch (error) {
    await failSource(row.id, error);
  }
  return getSource(row.id);
}

export async function createSourceFromUrl(input: { sourceType: "WORDPRESS" | "YOUTUBE"; url: string }): Promise<SourceDto> {
  const row = await sourceRepository.create({
    sourceType: input.sourceType,
    sourceName: input.url.trim().slice(0, 180),
    sourceUrl: input.url.trim().slice(0, 1000),
    status: "EXTRACTING",
  });
  await runUrlExtraction(row.id, input.sourceType, input.url);
  return getSource(row.id);
}

/** Re-runs extraction for a failed URL source (documents must be re-uploaded). */
export async function retryExtraction(id: string): Promise<SourceDto> {
  const row = await sourceRepository.findById(id);
  if (!row) throw new AppError("That source wasn't found.", { category: "NOT_FOUND" });
  if (row.sourceType === "DOCUMENT") {
    throw new AppError("Uploaded files aren't stored after extraction - upload the file again.", { category: "STATE", retryable: false });
  }
  if (!row.sourceUrl) throw new AppError("This source has no URL to retry.", { category: "STATE", retryable: false });
  await sourceRepository.update(id, { status: "EXTRACTING", errorMessage: null, errorDetail: null });
  await runUrlExtraction(id, row.sourceType as "WORDPRESS" | "YOUTUBE", row.sourceUrl);
  return getSource(id);
}

async function runUrlExtraction(id: string, sourceType: "WORDPRESS" | "YOUTUBE", url: string): Promise<void> {
  const started = Date.now();
  try {
    if (sourceType === "WORDPRESS") {
      const content = await extractWordPress(url);
      await applyExtraction(id, content);
    } else {
      const result = await extractYouTube(url);
      await applyExtraction(id, result.content);
      if (result.transcription) {
        const cfg = getPricingConfig();
        const seconds = result.transcription.durationSeconds ?? 0;
        const cost = result.transcription.provider === "demo" ? { amountUsd: 0, basis: "Demo transcription (no provider call)" } : estimateTranscriptionCost(cfg, seconds);
        await costRepository.create({
          category: "TRANSCRIPTION",
          kind: "ACTUAL",
          amountUsd: cost.amountUsd,
          basis: `${cost.basis} — priced from audio length; the provider reports no billing figure`,
          provider: result.transcription.provider,
          model: result.transcription.model,
          seconds,
          source: { connect: { id } },
        });
      }
    }
    logger.info("source.extracted", { sourceId: id, sourceType, ms: Date.now() - started });
  } catch (error) {
    await failSource(id, error);
  }
}

async function applyExtraction(id: string, content: NormalizedContent): Promise<void> {
  const maxChars = getMaxSourceChars();
  if (content.extractedText.length > maxChars) {
    throw new AppError(
      `This source is too long to process (${content.characterCount.toLocaleString()} characters, limit ${maxChars.toLocaleString()}). Try a shorter document, or split it and create videos from each part separately.`,
      { category: "VALIDATION", retryable: false },
    );
  }
  await sourceRepository.update(id, {
    sourceName: content.sourceName,
    sourceUrl: content.sourceUrl,
    originalFileName: content.originalFileName,
    title: content.title,
    author: content.author,
    extractedText: content.extractedText,
    condensedText: null,
    extractionMethod: content.extractionMethod,
    language: content.language,
    wordCount: content.wordCount,
    characterCount: content.characterCount,
    status: "READY",
    errorMessage: null,
    errorDetail: null,
  });
}

async function failSource(id: string, error: unknown): Promise<void> {
  const app = toAppError(error, "We couldn't extract content from this source.");
  logger.error("source.extraction.failed", { sourceId: id, category: app.category, detail: app.technicalDetail });
  await sourceRepository.update(id, {
    status: "FAILED",
    errorMessage: app.userMessage,
    errorDetail: app.technicalDetail ?? null,
  });
}

export async function deleteSource(id: string): Promise<void> {
  const row = await sourceRepository.findById(id);
  if (!row) throw new AppError("That source wasn't found.", { category: "NOT_FOUND" });
  // Remove generated files for every job under this source before the cascade delete.
  const jobs = await prisma.videoJob.findMany({ where: { batch: { sourceDocumentId: id } }, select: { id: true } });
  for (const job of jobs) {
    await removeJobDirectory(job.id).catch((error) => logger.warn("source.delete.files", { jobId: job.id, detail: String(error) }));
  }
  await sourceRepository.delete(id);
  logger.info("source.deleted", { sourceId: id, jobs: jobs.length });
}

/**
 * The representation sent to the LLM. Long sources are condensed ONCE, in a
 * single prompt (the extraction-time cap in getMaxSourceChars() keeps every
 * source well inside the content model's context window, so there is never a
 * need to split it into chunks) and cached on the row; short sources are sent
 * as-is. Cost of condensing is recorded against the source.
 */
export async function prepareSourceForAI(sourceId: string): Promise<{ source: SourceForAI; sourceType: SourceType }> {
  const row = await sourceRepository.findById(sourceId);
  if (!row) throw new AppError("That source wasn't found.", { category: "NOT_FOUND" });
  if (row.status !== "READY") throw new AppError("This source hasn't been extracted yet.", { category: "STATE" });

  const base = {
    title: row.title ?? row.sourceName,
    sourceType: row.sourceType,
    author: row.author,
  };

  if (row.condensedText) {
    return { source: { ...base, text: row.condensedText, wasCondensed: true }, sourceType: row.sourceType as SourceType };
  }
  if (row.extractedText.length <= getCondenseThresholdChars()) {
    return { source: { ...base, text: row.extractedText, wasCondensed: false }, sourceType: row.sourceType as SourceType };
  }

  const provider = getContentProvider();
  logger.info("source.condense.start", { sourceId, chars: row.extractedText.length });

  const attemptNumber = await jobRepository.nextAttemptNumber({ sourceDocumentId: sourceId, kind: "CONDENSE" });
  const attempt = await jobRepository.createAttempt({
    sourceDocumentId: sourceId,
    kind: "CONDENSE",
    provider: provider.name,
    model: provider.model,
    status: "STARTED",
    attemptNumber,
    requestMetadata: JSON.stringify({ chars: row.extractedText.length }),
  });

  let condensed: string;
  try {
    const result = await provider.condenseSource({ source: { ...base, text: "", wasCondensed: false }, text: row.extractedText });
    const cost = await recordLlmActual("CONDENSE", result, "Condense source", { sourceDocumentId: sourceId, attemptId: attempt.id });
    await jobRepository.updateAttempt(attempt.id, {
      status: "COMPLETED",
      completedAt: new Date(),
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      actualCost: cost,
    });
    const d = result.data;
    condensed =
      `${d.summary}\n\nKey points:\n- ${d.keyPoints.join("\n- ")}\n\nFacts:\n- ${d.facts.join("\n- ")}` +
      (d.notableQuotes.length ? `\n\nQuotes:\n- ${d.notableQuotes.join("\n- ")}` : "") +
      (d.entities.length ? `\n\nEntities: ${d.entities.join(", ")}` : "");
  } catch (error) {
    const app = toAppError(error);
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    throw app;
  }

  await sourceRepository.update(sourceId, { condensedText: condensed });
  return { source: { ...base, text: condensed, wasCondensed: true }, sourceType: row.sourceType as SourceType };
}
