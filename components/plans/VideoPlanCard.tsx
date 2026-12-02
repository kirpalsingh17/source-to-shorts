"use client";

import { CostLines } from "@/components/cost/CostBreakdown";
import { Badge, JobStatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Label } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { IndeterminateBar } from "@/components/ui/Progress";
import { CheckIcon, EditIcon, RefreshIcon } from "@/components/ui/icons";
import { videoModelLabel } from "@/lib/config/models";
import { platformLabel } from "@/lib/config/platforms";
import type { JobDto } from "@/lib/domain/dto";
import { hasStartedGeneration } from "@/lib/domain/status";
import { formatUsd } from "@/lib/pricing/pricing";

interface Props {
  job: JobDto;
  busy: boolean;
  onEdit: () => void;
  onRegenerate: () => void;
  onConfirm: (confirmed: boolean) => void;
  onRetry: () => void;
}

export function VideoPlanCard({ job, busy, onEdit, onRegenerate, onConfirm, onRetry }: Props) {
  const plan = job.plan;
  const confirmed = job.status === "CONFIRMED";
  const generating = job.status === "PLAN_GENERATING";
  const failed = job.status === "FAILED";
  const locked = hasStartedGeneration(job.status) || (failed && job.failedStage !== "PLAN");
  const estimateLines = job.cost.lines.filter((l) => l.kind === "ESTIMATE").map((l) => ({ label: labelFor(l.category), amountUsd: l.amountUsd, basis: l.basis }));

  return (
    <Card className={`animate-fade-up ${confirmed ? "card-selected" : ""}`} style={{ animationDelay: `${job.position * 60}ms` }} aria-labelledby={`plan-${job.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Label>Video {job.position}</Label>
            <JobStatusPill status={job.status} />
            {job.platform && <Badge tone="accent">{platformLabel(job.platform)}</Badge>}
            {plan?.userEdited && <Badge tone="info">Edited by you</Badge>}
            {plan && plan.version > 1 && <Badge tone="neutral">v{plan.version}</Badge>}
          </div>
          <h3 id={`plan-${job.id}`} className="mt-1 text-xl font-semibold leading-snug text-ink">
            {plan?.title ?? job.concept.title}
          </h3>
          <p className="mt-0.5 text-xs text-faint">
            Concept: {job.concept.title}
            {job.userInstructions && ` · Your notes: “${job.userInstructions.slice(0, 80)}${job.userInstructions.length > 80 ? "…" : ""}”`}
          </p>
        </div>
        <div className="mono text-right text-sm">
          <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Estimated</span>
          <span className="text-lg font-semibold text-ink">{formatUsd(job.cost.estimatedUsd, { approx: true })}</span>
        </div>
      </header>

      {generating && (
        <div className="mt-5 space-y-2">
          <p className="text-sm font-medium text-ink" aria-live="polite">
            Creating video plan…
          </p>
          <IndeterminateBar />
        </div>
      )}

      {failed && job.failedStage === "PLAN" && (
        <div className="mt-5">
          <ErrorState
            title="Plan generation failed"
            message={job.errorMessage ?? "The plan could not be generated."}
            detail={job.errorDetail}
            actions={
              <Button size="sm" variant="secondary" icon={<RefreshIcon />} onClick={onRetry} loading={busy}>
                Retry plan
              </Button>
            }
          />
        </div>
      )}

      {plan && !generating && (
        <div className="mt-5 space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Fact label="Duration" value={`${plan.duration} sec`} sub={`target ${job.requestedDuration} sec · ${plan.data.scenes.length} scenes`} />
            <Fact label="Visual style" value={plan.data.visualStyle} />
            <Fact label="Tone" value={plan.data.tone} sub={`${job.aspectRatio} · ${job.resolution} · ${videoModelLabel(job.videoModel)}`} />
          </div>

          <Section label="Hook">
            <p className="text-base italic leading-relaxed text-ink">“{plan.data.hook}”</p>
          </Section>
          <Section label="Narrative">
            <p className="text-sm leading-relaxed text-muted">{plan.data.narrative}</p>
          </Section>
          <Section label="Objective & audience">
            <p className="text-sm leading-relaxed text-muted">
              {plan.data.objective} <span className="text-faint">— for {plan.data.targetAudience}</span>
            </p>
          </Section>

          <Section label={`Scenes (${plan.data.scenes.length})`}>
            <ol className="space-y-2">
              {plan.data.scenes.map((scene, i) => (
                <li key={scene.id} className="grid gap-2 rounded-xl border border-line bg-bg-elevated p-3.5 sm:grid-cols-[auto_1fr]">
                  <span className="mono flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-xs font-bold text-accent-text">{i + 1}</span>
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-sm font-medium text-ink">
                      {scene.title} <span className="mono text-xs text-faint">· {scene.duration}s · {scene.transition}</span>
                    </p>
                    <p className="text-sm leading-relaxed text-muted">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Narration </span>
                      {scene.narration || <span className="italic text-faint">no narration</span>}
                    </p>
                    <p className="text-sm leading-relaxed text-muted">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Visual </span>
                      {scene.visualDirection}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Section>

          <Section label="Call to action">
            <p className="text-sm text-muted">{plan.data.cta}</p>
          </Section>

          <CostLines lines={estimateLines} title="Estimated cost for this video" />

          {locked ? (
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-sm text-faint">This plan is locked because generation has started.</p>
              <Button size="sm" variant="secondary" href={`/jobs/${job.id}`}>
                View generation details
              </Button>
            </footer>
          ) : (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon={<EditIcon />} onClick={onEdit} disabled={busy}>
                Edit plan
              </Button>
              <Button size="sm" variant="ghost" icon={<RefreshIcon />} onClick={onRegenerate} disabled={busy}>
                Regenerate plan
              </Button>
            </div>
            {confirmed ? (
              <Button size="md" variant="success" icon={<CheckIcon />} onClick={() => onConfirm(false)} disabled={busy}>
                Confirmed · click to unconfirm
              </Button>
            ) : (
              <Button size="md" variant="primary" icon={<CheckIcon />} onClick={() => onConfirm(true)} disabled={busy}>
                Confirm video
              </Button>
            )}
          </footer>
          )}
        </div>
      )}
    </Card>
  );
}

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-line bg-bg-elevated px-3.5 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-ink">{value}</p>
      {sub && <p className="text-xs text-faint">{sub}</p>}
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="mb-1.5">{label}</Label>
      {children}
    </div>
  );
}

export function labelFor(category: string): string {
  return (
    {
      VEO: "Video generation",
      VIDEO_PLAN: "Video planning",
      SCENE_PLAN: "Scene planning",
      ASSEMBLY: "Video assembly",
      CONTENT_ANALYSIS: "Content analysis",
      CONCEPTS: "Concept generation",
      CONDENSE: "Condense source",
      TRANSCRIPTION: "Transcription",
    }[category] ?? category
  );
}
