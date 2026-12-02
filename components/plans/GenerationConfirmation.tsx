"use client";

import { Button } from "@/components/ui/Button";
import { Card, Label } from "@/components/ui/Card";
import { InlineNotice } from "@/components/ui/ErrorState";
import { SparkIcon } from "@/components/ui/icons";
import type { JobDto } from "@/lib/domain/dto";
import { formatUsd, round2 } from "@/lib/pricing/pricing";

interface Props {
  jobs: JobDto[];
  aiMode: "real" | "demo";
  busy: boolean;
  onGenerate: () => void;
}

/**
 * Mandatory cost confirmation before video generation. Shows one line per
 * confirmed video (each priced independently), the additive total, and the
 * pricing disclaimer. Nothing is generated until the button is clicked.
 */
export function GenerationConfirmation({ jobs, aiMode, busy, onGenerate }: Props) {
  const confirmed = jobs.filter((j) => j.status === "CONFIRMED");
  const pending = jobs.filter((j) => ["PLAN_READY", "PLAN_EDITED", "PLAN_GENERATING", "DRAFT"].includes(j.status) || (j.status === "FAILED" && j.failedStage === "PLAN"));
  const total = round2(confirmed.reduce((s, j) => s + (j.cost.estimatedUsd ?? 0), 0));
  const scenes = confirmed.reduce((s, j) => s + j.plannedSceneDurations.length, 0);
  const seconds = confirmed.reduce((s, j) => s + j.plannedSeconds, 0);
  const demo = aiMode === "demo";

  return (
    <Card>
      <Label>Ready to generate</Label>
      <p className="mt-1 text-2xl font-semibold text-ink">
        {confirmed.length} separate video{confirmed.length === 1 ? "" : "s"}
      </p>
      {pending.length > 0 && (
        <p className="mt-1 text-xs text-faint">
          {pending.length} video{pending.length > 1 ? "s" : ""} not confirmed yet — {pending.length > 1 ? "they" : "it"} will stay out of this run until confirmed.
        </p>
      )}

      <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-bg-elevated">
        {confirmed.length === 0 && <li className="px-3.5 py-3 text-sm text-faint">Confirm at least one video plan to enable generation.</li>}
        {confirmed.map((job) => (
          <li key={job.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="block truncate text-ink">
                Video {job.position} · {job.plan?.title ?? job.concept.title}
              </span>
              <span className="block text-xs text-faint">
                {job.plannedSceneDurations.length} scenes · {job.plannedSeconds} s · {job.resolution}
              </span>
            </span>
            <span className="mono shrink-0 text-ink">{formatUsd(job.cost.estimatedUsd, { approx: true })}</span>
          </li>
        ))}
      </ul>

      <dl className="mt-4 space-y-1.5 text-sm">
        <div className="flex justify-between text-muted">
          <dt>Scenes to render</dt>
          <dd className="mono">{scenes}</dd>
        </div>
        <div className="flex justify-between text-muted">
          <dt>Video seconds</dt>
          <dd className="mono">{seconds} s</dd>
        </div>
        <div className="divider pt-1.5" />
        <div className="flex justify-between text-base font-semibold text-ink">
          <dt>Estimated total</dt>
          <dd className="mono">{formatUsd(total, { approx: true })}</dd>
        </div>
      </dl>

      <p className="mt-3 text-xs leading-relaxed text-faint">
        Costs are estimates based on configured provider pricing and expected generation duration. Actual provider costs may vary. Final API cost may vary based on
        actual generation usage.
      </p>

      <div className="mt-5 space-y-3">
        <Button variant="primary" size="lg" className="w-full" icon={<SparkIcon />} disabled={confirmed.length === 0} loading={busy} onClick={onGenerate}>
          {busy ? "Starting generation…" : `Confirm & Generate ${confirmed.length || ""} video${confirmed.length === 1 ? "" : "s"}`}
        </Button>
        {demo ? (
          <InlineNotice tone="warning">Demo mode: placeholder clips are rendered locally with FFmpeg. No provider is called and nothing is charged.</InlineNotice>
        ) : (
          <p className="text-center text-xs text-faint">
            Generating {confirmed.length || "these"} video{confirmed.length === 1 ? "" : "s"} will use AI services and may incur approximately {formatUsd(total)} in API costs.
          </p>
        )}
      </div>
    </Card>
  );
}
