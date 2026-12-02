import { GenerationDashboard } from "@/components/generate/GenerationDashboard";
import { WorkflowSteps } from "@/components/layout/WorkflowSteps";
import { getAiMode } from "@/lib/config/env";
import { batchLinks, loadBatchOr404 } from "@/lib/services/pageData";

export default async function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { batch } = await loadBatchOr404(id);
  const links = batchLinks(batch);

  return (
    <div>
      <WorkflowSteps current="results" links={{ create: links.create, plans: links.plans, generate: links.generate }} />
      <div className="mb-6 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Step 4 · Results</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Your videos</h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted sm:text-base">
          Each selected concept has been generated as its own video. Watch, open or retry them independently.
        </p>
      </div>
      <GenerationDashboard batch={batch} mode="results" aiMode={getAiMode()} />
    </div>
  );
}
