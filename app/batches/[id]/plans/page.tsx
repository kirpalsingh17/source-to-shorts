import { WorkflowSteps } from "@/components/layout/WorkflowSteps";
import { PlansWorkspace } from "@/components/plans/PlansWorkspace";
import { getAiMode } from "@/lib/config/env";
import { batchLinks, loadBatchOr404 } from "@/lib/services/pageData";

export default async function PlansPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { batch } = await loadBatchOr404(id);
  const links = batchLinks(batch);
  const started = batch.jobs.some((j) => ["SCENE_PLANNING", "GENERATING", "ASSEMBLING", "COMPLETED"].includes(j.status));

  return (
    <div>
      <WorkflowSteps current="plans" links={{ create: links.create, generate: started ? links.generate : undefined, results: started ? links.results : undefined }} />
      <div className="mb-6 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Step 2 · Plans</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Review your video plans</h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted sm:text-base">
          The director wrote an independent plan for each video. Edit anything you like, then confirm the videos you want to render. The video model is only
          called after you confirm and see the cost.
        </p>
      </div>
      <PlansWorkspace batch={batch} aiMode={getAiMode()} />
    </div>
  );
}
