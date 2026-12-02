import { GenerationDashboard } from "@/components/generate/GenerationDashboard";
import { WorkflowSteps } from "@/components/layout/WorkflowSteps";
import { getAiMode } from "@/lib/config/env";
import { batchLinks, loadBatchOr404 } from "@/lib/services/pageData";

export default async function GeneratePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { batch } = await loadBatchOr404(id);
  const links = batchLinks(batch);

  return (
    <div>
      <WorkflowSteps current="generate" links={{ create: links.create, plans: links.plans, results: links.results }} />
      <div className="mb-6 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Step 3 · Generate</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Generating your videos</h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted sm:text-base">
          Each video renders on its own: scene by scene, then assembled. You can refresh this page or come back later; progress is stored, not simulated.
        </p>
      </div>
      <GenerationDashboard batch={batch} mode="dashboard" aiMode={getAiMode()} />
    </div>
  );
}
