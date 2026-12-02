/**
 * Lightweight local history (server-only). Everything comes from SQLite.
 */

import "server-only";

import type { HistoryBatchDto, HistorySourceDto } from "@/lib/domain/dto";
import { deriveBatchStatus } from "@/lib/domain/jobs";
import type { AnalysisStatus, JobStatus, SourceStatus } from "@/lib/domain/status";
import { batchRepository } from "@/lib/db/repositories/batches";
import { sourceRepository } from "@/lib/db/repositories/sources";
import type { SourceType } from "@/lib/extraction/normalize";

export async function listHistory(): Promise<{ sources: HistorySourceDto[]; batches: HistoryBatchDto[] }> {
  const [sources, batches] = await Promise.all([sourceRepository.listRecent(50), batchRepository.listRecent(40)]);
  return {
    sources: sources.map((s) => ({
      id: s.id,
      title: s.title ?? s.sourceName,
      sourceType: s.sourceType as SourceType,
      status: s.status as SourceStatus,
      isDemo: s.isDemo,
      wordCount: s.wordCount,
      conceptCount: s._count.concepts,
      batchCount: s._count.batches,
      analysisStatus: (s.analyses[0]?.status as AnalysisStatus | undefined) ?? null,
      createdAt: s.createdAt.toISOString(),
    })),
    batches: batches.map((b) => ({
      id: b.id,
      sourceDocumentId: b.sourceDocumentId,
      sourceTitle: b.sourceDocument.title ?? b.sourceDocument.sourceName,
      sourceType: b.sourceDocument.sourceType as SourceType,
      isDemo: b.sourceDocument.isDemo,
      status: deriveBatchStatus(b.jobs.map((j) => ({ status: j.status as JobStatus }))),
      createdAt: b.createdAt.toISOString(),
      jobs: b.jobs.map((j) => {
        const finalAsset = j.assets.find((a) => a.status === "READY");
        return {
          id: j.id,
          position: j.position,
          title: j.concept.title,
          status: j.status as JobStatus,
          finalUrl: finalAsset?.filePath ?? null,
          aspectRatio: j.aspectRatio,
          isDemo: finalAsset?.isDemo ?? false,
          actualCost: j.actualCost,
          estimatedCost: j.estimatedCost,
        };
      }),
    })),
  };
}
