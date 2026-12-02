"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { CheckIcon, FilmIcon, PlayIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";
import { api, describeError } from "@/lib/client/api";
import type { HistoryBatchDto } from "@/lib/domain/dto";

export interface ExistingVideoOption {
  id: string;
  title: string;
  batchTitle: string;
  finalUrl: string | null;
  aspectRatio: string;
  isDemo: boolean;
}

/**
 * Grid of the user's own completed videos, each with a real play preview
 * (not just a muted thumbnail) via a modal — shared by any flow that needs
 * to pick "one of my videos" (VideoEditForm's "existing" sub-mode,
 * ExtendVideoForm). Fetches /api/history once and keeps its own selection;
 * `value`/`onChange` are the selected job id.
 */
export function ExistingVideoPicker({
  value,
  onChange,
  emptyHint = "finish one first",
}: {
  value: string;
  onChange: (jobId: string) => void;
  emptyHint?: string;
}) {
  const [completedJobs, setCompletedJobs] = useState<ExistingVideoOption[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);

  useEffect(() => {
    if (completedJobs !== null) return;
    api<{ batches: HistoryBatchDto[] }>("/api/history")
      .then(({ batches }) => {
        const jobs = batches.flatMap((b) =>
          b.jobs
            .filter((j) => j.status === "COMPLETED")
            .map((j) => ({ id: j.id, title: j.title, batchTitle: b.sourceTitle, finalUrl: j.finalUrl, aspectRatio: j.aspectRatio, isDemo: j.isDemo })),
        );
        setCompletedJobs(jobs);
        if (jobs.length && !value) onChange(jobs[0].id);
      })
      .catch((e) => setLoadError(describeError(e).message));
    // Only ever runs once per mount - `value`/`onChange` intentionally excluded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedJobs]);

  const previewJob = completedJobs?.find((j) => j.id === previewJobId) ?? null;

  if (loadError) return <ErrorState message={loadError} compact />;
  if (completedJobs === null) return <p className="text-sm text-faint">Loading your videos…</p>;
  if (completedJobs.length === 0) return <InlineNotice>You don&rsquo;t have any completed videos yet — {emptyHint}.</InlineNotice>;

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">Choose a video</p>
      <div role="radiogroup" aria-label="Choose a video" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {completedJobs.map((j) => {
          const active = j.id === value;
          return (
            <div
              key={j.id}
              role="radio"
              aria-checked={active}
              tabIndex={0}
              onClick={() => onChange(j.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onChange(j.id);
                }
              }}
              className={`cursor-pointer overflow-hidden rounded-xl border-2 text-left transition-colors ${
                active ? "border-accent bg-accent-soft" : "border-line bg-bg-elevated hover:border-line-strong"
              }`}
            >
              <div className="relative bg-black" style={{ aspectRatio: j.aspectRatio === "9:16" ? "9 / 16" : "16 / 9" }}>
                {j.finalUrl ? (
                  <video src={j.finalUrl} muted preload="metadata" playsInline className="h-full w-full object-cover" aria-hidden />
                ) : (
                  <div className="flex h-full items-center justify-center text-faint">
                    <FilmIcon className="h-6 w-6" />
                  </div>
                )}
                {j.finalUrl && (
                  <button
                    type="button"
                    aria-label={`Play "${j.title}"`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewJobId(j.id);
                    }}
                    className="absolute inset-0 flex items-center justify-center bg-black/10 text-white/80 transition-colors hover:bg-black/30 hover:text-white focus-visible:bg-black/30 focus-visible:text-white"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm">
                      <PlayIcon className="h-4 w-4 translate-x-[1px]" />
                    </span>
                  </button>
                )}
                <span
                  className={`absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border ${
                    active ? "border-accent bg-accent text-accent-ink" : "border-white/40 bg-black/40 text-transparent"
                  }`}
                >
                  <CheckIcon className="h-3 w-3" />
                </span>
                {j.isDemo && (
                  <span className="absolute left-1.5 top-1.5">
                    <Badge tone="warning">Demo</Badge>
                  </span>
                )}
              </div>
              <div className="p-2">
                <p className="truncate text-xs font-medium text-ink">{j.title}</p>
                <p className="truncate text-[11px] text-faint">{j.batchTitle}</p>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        open={Boolean(previewJob)}
        title={previewJob?.title ?? ""}
        description={previewJob?.batchTitle}
        onClose={() => setPreviewJobId(null)}
        footer={
          previewJob && (
            <Button
              variant="primary"
              onClick={() => {
                onChange(previewJob.id);
                setPreviewJobId(null);
              }}
            >
              Use this video
            </Button>
          )
        }
      >
        {previewJob?.finalUrl && (
          <video
            key={previewJob.id}
            src={previewJob.finalUrl}
            controls
            autoPlay
            playsInline
            className="w-full rounded-lg bg-black"
            style={{ aspectRatio: previewJob.aspectRatio === "9:16" ? "9 / 16" : "16 / 9", maxHeight: "70vh" }}
          />
        )}
      </Modal>
    </div>
  );
}
