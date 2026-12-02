import { notFound } from "next/navigation";

import { WorkflowSteps } from "@/components/layout/WorkflowSteps";
import { CreateVideosForm } from "@/components/source/CreateVideosForm";
import { SourceRetry } from "@/components/source/SourceRetry";
import { SourceTypeIcon, sourceTypeLabel } from "@/components/source/SourceTypeIcon";
import { Badge, SourceStatusPill } from "@/components/ui/Badge";
import { Card, Label } from "@/components/ui/Card";
import { getAiMode, getCondenseThresholdChars, getDefaultAspectRatio, getDefaultResolution, getDefaultTargetDuration, getVideoModelId } from "@/lib/config/env";
import { AppError } from "@/lib/domain/errors";
import { getPricingConfig } from "@/lib/pricing/server";
import { getSource } from "@/lib/services/sourceService";

/**
 * Revisiting a source from history: same "describe the videos you want"
 * step as the home page, just pre-loaded with a source that's already been
 * extracted (or a retry button when extraction failed).
 */
export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const source = await getSource(id).catch((e) => {
    if (e instanceof AppError && e.category === "NOT_FOUND") notFound();
    throw e;
  });

  return (
    <div>
      <WorkflowSteps current="create" />
      <div className="mb-6 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Create</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Create videos from this source</h1>
      </div>

      <div className="mx-auto max-w-2xl space-y-6">
        <Card padding="sm">
          <div className="flex flex-wrap items-center justify-between gap-3 p-1">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text">
                <SourceTypeIcon type={source.sourceType} />
              </span>
              <div className="min-w-0">
                <Label>Source</Label>
                <p className="truncate text-sm font-medium text-ink">{source.title}</p>
                <p className="text-xs text-faint">
                  {sourceTypeLabel(source.sourceType)} · {source.wordCount.toLocaleString()} words
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {source.isDemo && <Badge tone="warning">Demo data</Badge>}
              <SourceStatusPill status={source.status} />
            </div>
          </div>
        </Card>

        {source.status === "FAILED" ? (
          <SourceRetry source={source} />
        ) : (
          <CreateVideosForm
            sourceId={source.id}
            defaults={{
              aspectRatio: getDefaultAspectRatio(),
              resolution: getDefaultResolution(),
              targetDuration: getDefaultTargetDuration(),
              videoModel: getVideoModelId(),
            }}
            pricing={getPricingConfig()}
            sourceChars={source.characterCount}
            condenseThresholdChars={getCondenseThresholdChars()}
            aiMode={getAiMode()}
          />
        )}
      </div>
    </div>
  );
}
