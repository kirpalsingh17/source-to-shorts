import { notFound } from "next/navigation";

import { JobDetails } from "@/components/jobs/JobDetails";
import { AppError } from "@/lib/domain/errors";
import { getJob } from "@/lib/services/planService";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getJob(id).catch((e) => {
    if (e instanceof AppError && e.category === "NOT_FOUND") notFound();
    throw e;
  });
  return (
    <div>
      <div className="mb-6 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Video job</p>
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Generation details</h1>
        <p className="text-sm text-muted">Everything recorded for this video: plan, scenes, provider attempts, files and costs.</p>
      </div>
      <JobDetails job={job} />
    </div>
  );
}
