"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { useBatchPolling } from "@/hooks/useBatchPolling";
import { describeError, post } from "@/lib/client/api";
import type { BatchDto, JobDto } from "@/lib/domain/dto";
import { GenerationConfirmation } from "./GenerationConfirmation";
import { VideoPlanCard } from "./VideoPlanCard";
import { VideoPlanEditor } from "./VideoPlanEditor";

interface Props {
  batch: BatchDto;
  aiMode: "real" | "demo";
}

export function PlansWorkspace({ batch: initial, aiMode }: Props) {
  const router = useRouter();
  const [batch, setBatch] = useState(initial);
  const [editing, setEditing] = useState<JobDto | null>(null);
  const [busyJob, setBusyJob] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  const planning = batch.jobs.some((j) => j.status === "PLAN_GENERATING");
  useBatchPolling({ batchId: batch.id, active: planning, onUpdate: setBatch });

  const replaceJob = useCallback((job: JobDto) => setBatch((b) => ({ ...b, jobs: b.jobs.map((j) => (j.id === job.id ? job : j)) })), []);

  async function withJob(jobId: string, fn: () => Promise<JobDto>) {
    setBusyJob(jobId);
    setError(null);
    try {
      replaceJob(await fn());
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusyJob(null);
    }
  }

  const confirm = (job: JobDto, confirmed: boolean) => withJob(job.id, () => post<JobDto>(`/api/jobs/${job.id}/confirm`, { confirmed }));
  const retry = (job: JobDto) => withJob(job.id, () => post<JobDto>(`/api/jobs/${job.id}/retry`));
  const regenerate = (job: JobDto) => {
    const edited = job.plan?.userEdited;
    if (!window.confirm(`Regenerate the plan for Video ${job.position}?\n\n${edited ? "Your edited plan will be replaced" : "The current plan will be replaced"} by a new AI-generated version. This uses the content AI again.`)) return;
    withJob(job.id, () => post<JobDto>(`/api/jobs/${job.id}/plan`));
  };

  async function generate() {
    setStarting(true);
    setError(null);
    try {
      await post<BatchDto>(`/api/batches/${batch.id}/generate`);
      router.push(`/batches/${batch.id}/generate`);
    } catch (e) {
      setError(describeError(e));
      setStarting(false);
    }
  }

  const started = batch.jobs.some((j) => ["SCENE_PLANNING", "GENERATING", "ASSEMBLING", "COMPLETED"].includes(j.status) || (j.status === "FAILED" && j.failedStage !== "PLAN"));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-5">
        {error && <ErrorState message={error.message} detail={error.detail} />}
        {started && <InlineNotice>Some videos in this batch have already started generating. Their plans are locked; see the generation dashboard.</InlineNotice>}
        {batch.jobs.map((job) => (
          <VideoPlanCard
            key={job.id}
            job={job}
            busy={busyJob === job.id || starting}
            onEdit={() => setEditing(job)}
            onRegenerate={() => regenerate(job)}
            onConfirm={(c) => confirm(job, c)}
            onRetry={() => retry(job)}
          />
        ))}
      </div>

      <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        <GenerationConfirmation jobs={batch.jobs} aiMode={aiMode} busy={starting} onGenerate={generate} />
      </div>

      <VideoPlanEditor
        job={editing}
        onClose={() => setEditing(null)}
        onSaved={(job) => {
          replaceJob(job);
          setEditing(null);
        }}
      />
    </div>
  );
}
