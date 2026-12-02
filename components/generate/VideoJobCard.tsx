"use client";

import { CostPair } from "@/components/cost/CostBreakdown";
import { VideoPlayer } from "@/components/results/VideoPlayer";
import { Badge, JobStatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Label } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { IndeterminateBar } from "@/components/ui/Progress";
import { ExternalIcon, PlayIcon, RefreshIcon, XIcon } from "@/components/ui/icons";
import { videoModelLabel } from "@/lib/config/models";
import { platformLabel } from "@/lib/config/platforms";
import type { JobDto } from "@/lib/domain/dto";
import { FAILED_STAGE_LABEL, isJobActive } from "@/lib/domain/status";
import { StageChecklist } from "./SceneStatus";

interface Props {
  job: JobDto;
  busy: boolean;
  onRetry: (sceneId?: string) => void;
  onCancel: () => void;
  /** Results view: player first, less process detail. */
  mode?: "dashboard" | "results";
}

export function VideoJobCard({ job, busy, onRetry, onCancel, mode = "dashboard" }: Props) {
  const active = isJobActive(job.status);
  const done = job.status === "COMPLETED";
  const failed = job.status === "FAILED";
  const scenesDone = job.scenes.filter((s) => s.status === "COMPLETED").length;
  const currentScene = job.scenes.find((s) => s.status === "GENERATING" || s.status === "DOWNLOADING");
  const failedScenes = job.scenes.filter((s) => s.status === "FAILED");
  const headline =
    job.status === "SCENE_PLANNING"
      ? "Preparing scenes…"
      : job.status === "GENERATING"
        ? currentScene
          ? `Generating scene ${currentScene.sceneIndex + 1} of ${job.scenes.length}…`
          : `Generating… ${scenesDone} of ${job.scenes.length} scenes done`
        : job.status === "ASSEMBLING"
          ? "Assembling final video…"
          : null;

  return (
    <Card padding="none" className={`animate-fade-up overflow-hidden ${done ? "" : failed ? "border-[rgba(249,112,102,0.35)]" : ""}`} style={{ animationDelay: `${job.position * 60}ms` }}>
      <div className={`grid ${mode === "results" ? "md:grid-cols-[minmax(0,320px)_1fr]" : "md:grid-cols-[minmax(0,280px)_1fr]"}`}>
        {/* ---- Visual column ------------------------------------------------ */}
        <div className="border-b border-line bg-bg-elevated p-4 md:border-b-0 md:border-r">
          {done && job.finalAsset ? (
            <VideoPlayer asset={job.finalAsset} aspectRatio={job.aspectRatio} title={`Video ${job.position}: ${job.plan?.title ?? job.concept.title}`} className="mx-auto max-h-[420px]" />
          ) : (
            <div className="relative mx-auto flex max-h-[420px] items-center justify-center overflow-hidden rounded-xl border border-line bg-bg" style={{ aspectRatio: job.aspectRatio === "9:16" ? "9 / 16" : "16 / 9" }}>
              {active && (
                <div
                  aria-hidden
                  className="animate-drift absolute -inset-1/4 opacity-60 blur-3xl"
                  style={{ background: "radial-gradient(40% 40% at 30% 35%, rgba(192,51,79,0.5), transparent 70%), radial-gradient(35% 35% at 70% 65%, rgba(255,122,89,0.3), transparent 70%)" }}
                />
              )}
              <div className="relative flex flex-col items-center gap-3 p-4 text-center">
                {active ? (
                  <>
                    <span className="animate-pulse-ring flex h-12 w-12 items-center justify-center rounded-full border border-accent bg-bg/70">
                      <span className="h-2.5 w-2.5 rounded-full bg-accent" />
                    </span>
                    <p className="text-sm font-medium text-ink" aria-live="polite">
                      {headline}
                    </p>
                    <div className="w-32">
                      <IndeterminateBar />
                    </div>
                  </>
                ) : failed ? (
                  <>
                    <XIcon className="h-6 w-6 text-danger" />
                    <p className="text-sm font-medium text-danger">Failed during {job.failedStage ? FAILED_STAGE_LABEL[job.failedStage] : "generation"}</p>
                  </>
                ) : (
                  <>
                    <PlayIcon className="h-6 w-6 text-faint" />
                    <p className="text-sm text-faint">Not generated yet</p>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ---- Details column ------------------------------------------------ */}
        <div className="flex flex-col gap-4 p-5">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Label>Video {job.position}</Label>
                <JobStatusPill status={job.status} />
                {job.platform && <Badge tone="accent">{platformLabel(job.platform)}</Badge>}
                {job.isDemo && <Badge tone="warning">Demo</Badge>}
              </div>
              <h3 className="mt-1 text-lg font-semibold leading-snug text-ink">{job.plan?.title ?? job.concept.title}</h3>
              <p className="text-xs text-faint">
                Concept: {job.concept.title} · {job.plannedSeconds} sec · {job.scenes.length || job.plannedSceneDurations.length} scenes · {job.aspectRatio} · {job.resolution} ·{" "}
                {videoModelLabel(job.videoModel)}
              </p>
            </div>
          </header>

          {failed && (
            <ErrorState
              title={`Video ${job.position} failed`}
              message={job.errorMessage ?? "Generation failed."}
              detail={job.errorDetail}
              actions={
                <>
                  {failedScenes.length === 1 ? (
                    <Button size="sm" variant="secondary" icon={<RefreshIcon />} onClick={() => onRetry(failedScenes[0].id)} loading={busy}>
                      Retry scene {failedScenes[0].sceneIndex + 1} only
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" icon={<RefreshIcon />} onClick={() => onRetry()} loading={busy}>
                      Retry {job.failedStage ? FAILED_STAGE_LABEL[job.failedStage] : ""}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" href={`/jobs/${job.id}`} icon={<ExternalIcon />}>
                    View details
                  </Button>
                </>
              }
            />
          )}

          {mode === "dashboard" || active || failed ? <StageChecklist steps={job.stages} compact /> : null}

          {done && (
            <div className="grid gap-3 sm:grid-cols-2">
              <CostPair estimated={job.cost.estimatedUsd} actual={job.cost.actualUsd} actualLabel={job.cost.veoActualIsDurationBased ? "Recorded" : "Actual"} />
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <Info label="Scenes" value={String(job.scenes.length)} />
                <Info label="Duration" value={job.finalAsset?.duration ? `${Math.round(job.finalAsset.duration)} sec` : `${job.plannedSeconds} sec`} />
                <Info label="Model" value={videoModelLabel(job.videoModel)} />
                <Info label="Resolution" value={job.resolution} />
              </dl>
            </div>
          )}

          {done && mode === "results" && job.plan && (
            <div className="space-y-3">
              <div>
                <Label className="mb-1">Hook</Label>
                <p className="text-sm italic leading-relaxed text-ink">“{job.plan.data.hook}”</p>
              </div>
              <div>
                <Label className="mb-1">Narrative</Label>
                <p className="text-sm leading-relaxed text-muted">{job.plan.data.narrative}</p>
              </div>
              <div>
                <Label className="mb-1.5">Scenes</Label>
                <ol className="flex flex-wrap gap-1.5">
                  {job.scenes.map((scene) => (
                    <li key={scene.id} className="rounded-lg border border-line bg-bg-elevated px-2.5 py-1 text-xs text-muted" title={scene.visualPrompt}>
                      <span className="font-semibold text-ink">{scene.sceneIndex + 1}</span> · {scene.duration}s
                      {scene.narration && <span className="text-faint"> · {scene.narration.slice(0, 48)}{scene.narration.length > 48 ? "…" : ""}</span>}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}

          <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" href={`/jobs/${job.id}`} icon={<ExternalIcon />}>
                View details
              </Button>
              {done && job.finalAsset && (
                <Button size="sm" variant="secondary" href={job.finalAsset.url} icon={<PlayIcon />}>
                  Open MP4
                </Button>
              )}
            </div>
            {active && (
              <Button size="sm" variant="ghost" className="text-danger" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
            )}
          </footer>
        </div>
      </div>
    </Card>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-bg-elevated px-2.5 py-2">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium text-ink">{value}</dd>
    </div>
  );
}
