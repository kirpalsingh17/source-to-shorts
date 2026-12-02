"use client";

import Link from "next/link";
import { useState } from "react";

import { SourceTypeIcon, sourceTypeLabel } from "@/components/source/SourceTypeIcon";
import { Badge, BatchStatusPill, SourceStatusPill, jobTone } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Spinner } from "@/components/ui/Spinner";
import { LayersIcon, TrashIcon } from "@/components/ui/icons";
import { del, describeError } from "@/lib/client/api";
import type { HistoryBatchDto, HistorySourceDto } from "@/lib/domain/dto";
import { JOB_STATUS_LABEL } from "@/lib/domain/status";
import { formatUsd } from "@/lib/pricing/pricing";

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return "Today";
  if (same(d, yesterday)) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

function groupByDay<T extends { createdAt: string }>(items: T[]): { day: string; items: T[] }[] {
  const groups: { day: string; items: T[] }[] = [];
  for (const item of items) {
    const day = dayLabel(item.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

/** Small icon-only delete button, always visible (not hover-only, so it works on touch). */
function DeleteButton({ label, busy, onDelete }: { label: string; busy: boolean; onDelete: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDelete();
      }}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-faint transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-60"
    >
      {busy ? <Spinner className="h-4 w-4" /> : <TrashIcon className="h-4 w-4" />}
    </button>
  );
}

export function HistoryList({ sources: initialSources, batches: initialBatches, compact }: { sources: HistorySourceDto[]; batches: HistoryBatchDto[]; compact?: boolean }) {
  const [sources, setSources] = useState(initialSources);
  const [batches, setBatches] = useState(initialBatches);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  async function deleteSource(source: HistorySourceDto) {
    if (!window.confirm(`Delete "${source.title}"? This also removes its concepts, any video batches created from it, and their generated files. This can't be undone.`)) return;
    setBusyId(source.id);
    setError(null);
    try {
      await del(`/api/sources/${source.id}`);
      setSources((list) => list.filter((s) => s.id !== source.id));
      setBatches((list) => list.filter((b) => b.sourceDocumentId !== source.id));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteBatch(batch: HistoryBatchDto) {
    if (!window.confirm(`Delete this video batch for "${batch.sourceTitle}"? This removes its generated video files. This can't be undone.`)) return;
    setBusyId(batch.id);
    setError(null);
    try {
      await del(`/api/batches/${batch.id}`);
      setBatches((list) => list.filter((b) => b.id !== batch.id));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusyId(null);
    }
  }

  if (sources.length === 0 && batches.length === 0) {
    return compact ? (
      <p className="card p-5 text-sm text-faint">Nothing yet. Your extracted sources will show up here.</p>
    ) : (
      <EmptyState icon={<LayersIcon className="h-5 w-5" />} title="No history yet" description="Sources you extract and videos you generate will be listed here, grouped by day." />
    );
  }

  return (
    <div className="space-y-8">
      {error && <ErrorState message={error.message} detail={error.detail} compact />}

      {batches.length > 0 && (
        <section className="space-y-4">
          {!compact && <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted">Video batches</h2>}
          {groupByDay(batches).map((group) => (
            <div key={group.day} className="space-y-2">
              <p className="text-xs font-semibold text-faint">
                {group.day} · {group.items.reduce((n, b) => n + b.jobs.filter((j) => j.status === "COMPLETED").length, 0)} video(s) completed
              </p>
              {group.items.map((batch) => (
                <div key={batch.id} className="card card-hover p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/batches/${batch.id}/results`} className="flex min-w-0 flex-1 items-center gap-2">
                      <SourceTypeIcon type={batch.sourceType} className="h-4 w-4 shrink-0 text-muted" />
                      <span className="truncate text-sm font-medium text-ink">{batch.sourceTitle}</span>
                      {batch.isDemo && <Badge tone="warning">Demo data</Badge>}
                    </Link>
                    <div className="flex shrink-0 items-center gap-2">
                      <BatchStatusPill status={batch.status} />
                      <DeleteButton label={`Delete batch for ${batch.sourceTitle}`} busy={busyId === batch.id} onDelete={() => deleteBatch(batch)} />
                    </div>
                  </div>
                  <Link href={`/batches/${batch.id}/results`}>
                    <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                      {batch.jobs.map((job) => (
                        <li key={job.id} className="flex items-center justify-between gap-2 rounded-lg bg-bg-elevated px-3 py-1.5 text-xs">
                          <span className="truncate text-muted">
                            <span className="text-faint">Video {job.position} · </span>
                            {job.title}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            {job.actualCost != null && <span className="mono text-faint">{formatUsd(job.actualCost)}</span>}
                            <Badge tone={jobTone(job.status).tone}>{JOB_STATUS_LABEL[job.status]}</Badge>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Link>
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {sources.length > 0 && (
        <section className="space-y-4">
          {!compact && <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted">Sources</h2>}
          {groupByDay(sources).map((group) => (
            <div key={group.day} className="space-y-2">
              <p className="text-xs font-semibold text-faint">{group.day}</p>
              {group.items.map((source) => (
                <div key={source.id} className="card card-hover flex items-center gap-3 p-3.5">
                  <Link href={`/sources/${source.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-elevated text-muted">
                      <SourceTypeIcon type={source.sourceType} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink">{source.title}</span>
                        {source.isDemo && <Badge tone="warning">Demo</Badge>}
                      </span>
                      <span className="block text-xs text-faint">
                        {sourceTypeLabel(source.sourceType)} · {source.wordCount.toLocaleString()} words
                        {source.conceptCount > 0 && ` · ${source.conceptCount} concepts`}
                        {source.batchCount > 0 && ` · ${source.batchCount} batch${source.batchCount > 1 ? "es" : ""}`}
                      </span>
                    </span>
                  </Link>
                  {!compact && <SourceStatusPill status={source.status} />}
                  <DeleteButton label={`Delete ${source.title}`} busy={busyId === source.id} onDelete={() => deleteSource(source)} />
                </div>
              ))}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
