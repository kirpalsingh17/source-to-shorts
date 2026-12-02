"use client";

import { useCallback, useState } from "react";

import { BatchStatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Label } from "@/components/ui/Card";
import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { ArrowRightIcon } from "@/components/ui/icons";
import { useBatchPolling } from "@/hooks/useBatchPolling";
import { describeError, post } from "@/lib/client/api";
import type { BatchDto, JobDto } from "@/lib/domain/dto";
import { isJobActive } from "@/lib/domain/status";
import { formatUsd } from "@/lib/pricing/pricing";
import { VideoJobCard } from "./VideoJobCard";

interface Props {
  batch: BatchDto;
  mode: "dashboard" | "results";
  aiMode: "real" | "demo";
}

/**
 * Generation dashboard + results grid share this component. Every job is its
 * own card with its own status, checklist, retry and player. Polling runs
 * while any job is active and stops on its own.
 */
export function GenerationDashboard({ batch: initial, mode, aiMode }: Props) {
  const [batch, setBatch] = useState(initial);
  const [busyJob, setBusyJob] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  const anyActive = batch.jobs.some((j) => isJobActive(j.status));
  useBatchPolling({ batchId: batch.id, active: anyActive, onUpdate: setBatch });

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

  const s = batch.summary;
  const allSettled = !anyActive && batch.jobs.every((j) => ["COMPLETED", "FAILED", "CANCELLED"].includes(j.status));
  const notStarted = batch.jobs.filter((j) => ["DRAFT", "PLAN_GENERATING", "PLAN_READY", "PLAN_EDITED", "CONFIRMED"].includes(j.status));

  return (
    <div className="space-y-6">
      <Card padding="sm" className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <BatchStatusPill status={batch.status} />
          <p className="text-sm text-muted" aria-live="polite">
            <span className="font-semibold text-ink">
              {s.completed} of {s.total}
            </span>{" "}
            video{s.total === 1 ? "" : "s"} completed
            {s.generating > 0 && ` · ${s.generating} generating`}
            {s.failed > 0 && ` · ${s.failed} failed`}
            {s.waiting > 0 && ` · ${s.waiting} not started`}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <dl className="mono flex gap-4 text-xs text-faint">
            <div>
              <dt className="inline">Estimated </dt>
              <dd className="inline text-muted">{formatUsd(batch.estimatedTotalUsd, { approx: true })}</dd>
            </div>
            <div>
              <dt className="inline">Recorded </dt>
              <dd className="inline text-muted">{batch.actualTotalUsd === null ? "—" : formatUsd(batch.actualTotalUsd)}</dd>
            </div>
          </dl>
          {mode === "dashboard" && allSettled && (
            <Button variant="primary" size="sm" href={`/batches/${batch.id}/results`} icon={<ArrowRightIcon />}>
              View results
            </Button>
          )}
        </div>
      </Card>

      {error && <ErrorState message={error.message} detail={error.detail} />}
      {aiMode === "demo" && mode === "dashboard" && anyActive && (
        <InlineNotice tone="warning">Demo mode: clips are placeholder renders created locally. The pipeline (polling, download, assembly) is real; the pictures are not.</InlineNotice>
      )}
      {notStarted.length > 0 && (
        <InlineNotice>
          {notStarted.length} video{notStarted.length > 1 ? "s were" : " was"} not confirmed and {notStarted.length > 1 ? "have" : "has"} not started.{" "}
          <a href={`/batches/${batch.id}/plans`} className="underline">
            Go back to plans
          </a>{" "}
          to confirm {notStarted.length > 1 ? "them" : "it"}.
        </InlineNotice>
      )}

      <div className="space-y-5">
        {batch.jobs.map((job) => (
          <VideoJobCard
            key={job.id}
            job={job}
            mode={mode}
            busy={busyJob === job.id}
            onRetry={(sceneId) => withJob(job.id, () => post<JobDto>(`/api/jobs/${job.id}/retry`, { sceneId: sceneId ?? null }))}
            onCancel={() => {
              if (confirm(`Cancel Video ${job.position}? Clips already generated are kept on disk but the video will not be assembled.`)) {
                withJob(job.id, () => post<JobDto>(`/api/jobs/${job.id}/cancel`));
              }
            }}
          />
        ))}
      </div>

      {mode === "results" && (
        <Card padding="sm">
          <Label className="mb-1">About the cost figures</Label>
          <p className="text-xs leading-relaxed text-faint">
            Estimated = configured provider pricing × planned generation. Recorded = real token usage for the content AI, and clip length × configured rate for the
            video model (it reports no billing figure, so this is duration-based, never invented). Local FFmpeg assembly is $0.
          </p>
        </Card>
      )}
    </div>
  );
}
