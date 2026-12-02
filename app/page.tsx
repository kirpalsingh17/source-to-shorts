import Link from "next/link";

import { WorkflowSteps } from "@/components/layout/WorkflowSteps";
import { QuickCreateFlow } from "@/components/source/QuickCreateFlow";
import { HistoryList } from "@/components/history/HistoryList";
import { getAiMode, getCondenseThresholdChars, getDefaultAspectRatio, getDefaultResolution, getDefaultTargetDuration, getVideoModelId } from "@/lib/config/env";
import { getPricingConfig } from "@/lib/pricing/server";
import { listHistory } from "@/lib/services/historyService";

export default async function HomePage() {
  const history = await listHistory();
  const recent = history.sources.slice(0, 6);

  return (
    <div className="space-y-10">
      <WorkflowSteps current="create" />

      <section className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Create</p>
            <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
              Turn your content into <span className="text-gradient">videos</span>
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-muted">
              Upload a document, tell the director what you want in your own words, and pick how many independent videos to create.
              Everything else — planning, generation, review — happens next.
            </p>
          </div>
          <QuickCreateFlow
            defaults={{
              aspectRatio: getDefaultAspectRatio(),
              resolution: getDefaultResolution(),
              targetDuration: getDefaultTargetDuration(),
              videoModel: getVideoModelId(),
            }}
            pricing={getPricingConfig()}
            condenseThresholdChars={getCondenseThresholdChars()}
            aiMode={getAiMode()}
          />
        </div>

        <aside className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted">Recent sources</h2>
            <Link href="/history" className="text-xs text-accent-text hover:underline">
              Full history
            </Link>
          </div>
          <HistoryList sources={recent} batches={[]} compact />
        </aside>
      </section>
    </div>
  );
}
