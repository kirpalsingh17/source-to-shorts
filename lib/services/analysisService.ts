/**
 * Content analysis + concept generation (server-only). Both are explicit,
 * user-triggered, paid operations; each call is recorded as an attempt with
 * its real token usage.
 */

import "server-only";

import { getContentProvider } from "@/lib/ai";
import { AppError, toAppError } from "@/lib/domain/errors";
import type { AnalysisDto, ConceptDto, ConceptEditInput } from "@/lib/domain/dto";
import { toggleConceptSelection } from "@/lib/domain/selection";
import { conceptRepository } from "@/lib/db/repositories/concepts";
import { jobRepository } from "@/lib/db/repositories/jobs";
import { sourceRepository } from "@/lib/db/repositories/sources";
import { prisma } from "@/lib/db/client";
import { logger } from "@/lib/logging";
import type { ContentAnalysisOutput } from "@/lib/validation/schemas";
import { recordLlmActual } from "./costService";
import { toAnalysisDto, toConceptDto } from "./serializers";
import { prepareSourceForAI } from "./sourceService";

export async function analyzeSource(sourceId: string): Promise<AnalysisDto> {
  const { source } = await prepareSourceForAI(sourceId);
  const provider = getContentProvider();

  const analysis = await sourceRepository.createAnalysis({
    sourceDocument: { connect: { id: sourceId } },
    status: "RUNNING",
    provider: provider.name,
    model: provider.model,
  });
  const attemptNumber = await jobRepository.nextAttemptNumber({ sourceDocumentId: sourceId, kind: "CONTENT_ANALYSIS" });
  const attempt = await jobRepository.createAttempt({
    sourceDocumentId: sourceId,
    kind: "CONTENT_ANALYSIS",
    provider: provider.name,
    model: provider.model,
    status: "STARTED",
    attemptNumber,
    requestMetadata: JSON.stringify({ chars: source.text.length, condensed: source.wasCondensed }),
  });

  const started = Date.now();
  try {
    const result = await provider.analyzeContent({ source });
    const cost = await recordLlmActual("CONTENT_ANALYSIS", result, "Content analysis", { sourceDocumentId: sourceId, attemptId: attempt.id });
    await jobRepository.updateAttempt(attempt.id, {
      status: "COMPLETED",
      completedAt: new Date(),
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      actualCost: cost,
    });
    const d = result.data;
    const updated = await sourceRepository.updateAnalysis(analysis.id, {
      status: "READY",
      summary: d.summary,
      keyTopics: JSON.stringify(d.majorTopics),
      themes: JSON.stringify(d.recurringThemes),
      facts: JSON.stringify(d.importantFacts),
      audienceInsights: JSON.stringify(d.audienceOpportunities),
      analysisJson: JSON.stringify(d),
      promptVersion: result.promptVersion,
      provider: result.provider,
      model: result.model,
    });
    if (d.language && d.language.length <= 8) {
      await sourceRepository.update(sourceId, { language: d.language.toLowerCase() });
    }
    logger.info("analysis.completed", { sourceId, ms: Date.now() - started, provider: result.provider, model: result.model });
    return toAnalysisDto(updated);
  } catch (error) {
    const app = toAppError(error, "Content analysis failed.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    await sourceRepository.updateAnalysis(analysis.id, { status: "FAILED", errorMessage: app.userMessage, errorDetail: app.technicalDetail ?? null });
    logger.error("analysis.failed", { sourceId, category: app.category, detail: app.technicalDetail });
    throw app;
  }
}

export async function listConcepts(sourceId: string): Promise<ConceptDto[]> {
  const rows = await prisma.videoConcept.findMany({
    where: { sourceDocumentId: sourceId },
    orderBy: { displayOrder: "asc" },
    include: { _count: { select: { jobs: true } } },
  });
  return rows.map((r) => toConceptDto(r));
}

export async function generateConcepts(sourceId: string): Promise<ConceptDto[]> {
  const analysisRow = await sourceRepository.latestAnalysis(sourceId);
  if (!analysisRow || analysisRow.status !== "READY" || !analysisRow.analysisJson) {
    throw new AppError("Analyse the content before generating concepts.", { category: "STATE" });
  }
  const analysis = JSON.parse(analysisRow.analysisJson) as ContentAnalysisOutput;
  const { source } = await prepareSourceForAI(sourceId);
  const provider = getContentProvider();

  const attemptNumber = await jobRepository.nextAttemptNumber({ sourceDocumentId: sourceId, kind: "CONCEPTS" });
  const attempt = await jobRepository.createAttempt({
    sourceDocumentId: sourceId,
    kind: "CONCEPTS",
    provider: provider.name,
    model: provider.model,
    status: "STARTED",
    attemptNumber,
  });

  try {
    const result = await provider.generateConcepts({ source, analysis });
    const cost = await recordLlmActual("CONCEPTS", result, "Concept generation", { sourceDocumentId: sourceId, attemptId: attempt.id });
    await jobRepository.updateAttempt(attempt.id, {
      status: "COMPLETED",
      completedAt: new Date(),
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      actualCost: cost,
    });

    // Keep any concept the user edited/selected; add the new ones after them.
    const kept = await prisma.videoConcept.findMany({ where: { sourceDocumentId: sourceId, OR: [{ userEdited: true }, { selected: true }, { jobs: { some: {} } }] } });
    const offset = kept.length;
    await conceptRepository.replaceGenerated(
      sourceId,
      result.data.concepts.map((c, i) => ({
        sourceDocumentId: sourceId,
        analysisId: analysisRow.id,
        title: c.title,
        description: c.shortDescription,
        videoAngle: c.videoAngle,
        whyThisWorks: c.whyThisWorks,
        keyTopics: JSON.stringify(c.keyTopics),
        targetAudience: c.targetAudience,
        suggestedHook: c.suggestedHook,
        suggestedFormat: c.suggestedFormat,
        estimatedDuration: c.estimatedDurationSeconds,
        displayOrder: offset + i,
        promptVersion: result.promptVersion,
      })),
    );
    logger.info("concepts.generated", { sourceId, count: result.data.concepts.length, kept: offset });
    return listConcepts(sourceId);
  } catch (error) {
    const app = toAppError(error, "Concept generation failed.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    logger.error("concepts.failed", { sourceId, category: app.category, detail: app.technicalDetail });
    throw app;
  }
}

export async function editConcept(conceptId: string, input: ConceptEditInput): Promise<ConceptDto> {
  const existing = await conceptRepository.findById(conceptId);
  if (!existing) throw new AppError("That concept wasn't found.", { category: "NOT_FOUND" });
  const title = input.title.trim();
  if (!title) throw new AppError("A concept needs a title.", { category: "VALIDATION" });
  const duration = Math.round(Number(input.estimatedDuration));
  if (!Number.isFinite(duration) || duration < 10 || duration > 120) {
    throw new AppError("Duration must be between 10 and 120 seconds.", { category: "VALIDATION" });
  }
  const row = await conceptRepository.update(conceptId, {
    title: title.slice(0, 200),
    description: input.description.trim().slice(0, 2000),
    videoAngle: input.videoAngle.trim().slice(0, 1000),
    targetAudience: input.targetAudience.trim().slice(0, 300),
    suggestedHook: input.suggestedHook.trim().slice(0, 500),
    keyTopics: JSON.stringify(input.keyTopics.map((t) => t.trim()).filter(Boolean).slice(0, 12)),
    estimatedDuration: duration,
    additionalInstructions: input.additionalInstructions?.trim() ? input.additionalInstructions.trim().slice(0, 2000) : null,
    userEdited: true,
  });
  return toConceptDto(row);
}

export async function toggleSelect(conceptId: string): Promise<{ concept: ConceptDto; selectedCount: number; message?: string }> {
  const concept = await conceptRepository.findById(conceptId);
  if (!concept) throw new AppError("That concept wasn't found.", { category: "NOT_FOUND" });
  const selectedRows = await conceptRepository.listSelected(concept.sourceDocumentId);
  const result = toggleConceptSelection(selectedRows.map((c) => c.id), conceptId);
  if (!result.changed) {
    return { concept: toConceptDto(concept), selectedCount: selectedRows.length, message: result.message };
  }
  const updated = await conceptRepository.update(conceptId, { selected: result.selectedIds.includes(conceptId) });
  return { concept: toConceptDto(updated), selectedCount: result.selectedIds.length };
}
