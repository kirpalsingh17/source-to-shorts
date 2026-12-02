"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { CostLines, CostPair } from "@/components/cost/CostBreakdown";
import { StageChecklist } from "@/components/generate/SceneStatus";
import { labelFor } from "@/components/plans/VideoPlanCard";
import { VideoPlayer } from "@/components/results/VideoPlayer";
import { Badge, JobStatusPill, sceneTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, Label } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { TextArea } from "@/components/ui/Field";
import { ArrowLeftIcon, RefreshIcon, SparkIcon, TrashIcon } from "@/components/ui/icons";
import { videoModelLabel } from "@/lib/config/models";
import { platformLabel } from "@/lib/config/platforms";
import { api, del, describeError, post } from "@/lib/client/api";
import type { JobDto } from "@/lib/domain/dto";
import { isJobActive } from "@/lib/domain/status";

export function JobDetails({ job: initial }: { job: JobDto }) {
  const router = useRouter();
  const [job, setJob] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);
  const [extending, setExtending] = useState(false);
  const [extendInstructions, setExtendInstructions] = useState("");

  const active = isJobActive(job.status);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const next = await api<JobDto>(`/api/jobs/${job.id}`);
        if (!cancelled) setJob(next);
      } catch {
        // keep polling
      }
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, job.id]);

  async function run(kind: string, fn: () => Promise<JobDto | void>) {
    setBusy(kind);
    setError(null);
    try {
      const result = await fn();
      if (result) setJob(result);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  const actualLines = job.cost.lines.filter((l) => l.kind === "ACTUAL");
  const estimateLines = job.cost.lines.filter((l) => l.kind === "ESTIMATE");

  async function submitExtend() {
    setBusy("extend");
    setError(null);
    try {
      const result = await post<JobDto>(`/api/jobs/${job.id}/extend`, { instructions: extendInstructions.trim() || null });
      setJob(result);
      setExtending(false);
      setExtendInstructions("");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" href={`/batches/${job.batchId}/results`} icon={<ArrowLeftIcon />}>
          Back to batch
        </Button>
        <div className="flex gap-2">
          {job.status === "FAILED" && (
            <Button size="sm" variant="secondary" icon={<RefreshIcon />} loading={busy === "retry"} onClick={() => run("retry", () => post<JobDto>(`/api/jobs/${job.id}/retry`))}>
              Retry {job.failedStage?.toLowerCase().replace("_", " ")}
            </Button>
          )}
          {job.status === "COMPLETED" && !extending && (
            <Button size="sm" variant="secondary" icon={<SparkIcon />} onClick={() => setExtending(true)}>
              Extend video
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-danger"
            icon={<TrashIcon />}
            loading={busy === "delete"}
            onClick={() => {
              if (confirm("Delete this video job and its generated files?")) run("delete", async () => {
                await del(`/api/jobs/${job.id}`);
                router.push(`/batches/${job.batchId}/results`);
              });
            }}
          >
            Delete
          </Button>
        </div>
      </div>

      {error && <ErrorState message={error.message} detail={error.detail} />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap items-center gap-2">
              <Label>Video {job.position}</Label>
              <JobStatusPill status={job.status} />
              {job.isDemo && <Badge tone="warning">Demo</Badge>}
            </div>
            <h2 className="mt-1 text-2xl font-semibold text-ink">{job.plan?.title ?? job.concept.title}</h2>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <Item label="Source" value={job.sourceTitle} />
              <Item label="Concept" value={job.concept.title} />
              <Item label="Platform" value={platformLabel(job.platform)} />
              <Item label="User instructions" value={job.userInstructions ?? "—"} />
              <Item label="Format" value={`${job.aspectRatio} · ${job.resolution} · ${videoModelLabel(job.videoModel)}`} />
              <Item label="Target / planned duration" value={`${job.requestedDuration} sec / ${job.plannedSeconds} sec`} />
              <Item label="Timing" value={`created ${new Date(job.createdAt).toLocaleString()}${job.completedAt ? ` · completed ${new Date(job.completedAt).toLocaleString()}` : ""}`} />
            </dl>
            {job.errorMessage && <div className="mt-4"><ErrorState title={`Failed during ${job.failedStage?.toLowerCase().replace("_", " ")}`} message={job.errorMessage} detail={job.errorDetail} /></div>}
          </Card>

          {job.finalAsset && (
            <Card>
              <Label className="mb-3">Final video</Label>
              <VideoPlayer asset={job.finalAsset} aspectRatio={job.aspectRatio} title={job.plan?.title ?? job.concept.title} className="mx-auto max-h-[520px]" />
              <p className="mono mt-2 text-xs text-faint">
                {job.finalAsset.url} · {job.finalAsset.width}×{job.finalAsset.height} · {job.finalAsset.duration ? `${job.finalAsset.duration}s` : ""} ·{" "}
                {job.finalAsset.fileSize ? `${(job.finalAsset.fileSize / 1024 / 1024).toFixed(1)} MB` : ""}
              </p>
              {extending && (
                <div className="mt-4 space-y-3 rounded-xl border border-line bg-bg-elevated p-4">
                  <TextArea
                    label="What should the extra scene add? (optional)"
                    rows={2}
                    placeholder="e.g. Add a scene covering the pricing, in the same style"
                    value={extendInstructions}
                    onChange={(e) => setExtendInstructions(e.target.value)}
                    hint="Continues directly from the last clip using the video model's extend mode — same presenter, style and continuity. Adds one 8 sec scene."
                  />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => { setExtending(false); setExtendInstructions(""); }} disabled={busy === "extend"}>
                      Cancel
                    </Button>
                    <Button size="sm" variant="primary" icon={<SparkIcon />} loading={busy === "extend"} onClick={submitExtend}>
                      Generate extra scene
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}

          {job.plan && (
            <Card>
              <Label className="mb-2">
                Video plan · v{job.plan.version} · {job.plan.userEdited ? "edited by you" : `${job.plan.provider} / ${job.plan.model}`} · prompt {job.plan.promptVersion ?? "—"}
              </Label>
              <p className="text-base italic text-ink">“{job.plan.data.hook}”</p>
              <p className="mt-2 text-sm text-muted">{job.plan.data.narrative}</p>
              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-accent-text">Full plan JSON</summary>
                <pre className="mono mt-2 max-h-80 overflow-auto rounded-lg bg-black/30 p-3 text-[11px] text-muted">{JSON.stringify(job.plan.data, null, 2)}</pre>
              </details>
            </Card>
          )}

          <Card>
            <Label className="mb-3">Scenes ({job.scenes.length})</Label>
            {job.scenes.length === 0 ? (
              <p className="text-sm text-faint">Scenes are created when generation starts.</p>
            ) : (
              <ol className="space-y-3">
                {job.scenes.map((scene) => (
                  <li key={scene.id} className="rounded-xl border border-line bg-bg-elevated p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-ink">
                        Scene {scene.sceneIndex + 1} <span className="mono text-xs text-faint">· {scene.duration}s · {scene.transition}</span>
                      </p>
                      <div className="flex items-center gap-2">
                        {scene.isExtension && <Badge tone="accent">Extended</Badge>}
                        <Badge tone={sceneTone(scene.status)} dot pulse={scene.status === "GENERATING" || scene.status === "DOWNLOADING"}>
                          {scene.status}
                        </Badge>
                        {scene.status === "FAILED" && job.status === "FAILED" && (
                          <Button size="sm" variant="secondary" icon={<RefreshIcon />} loading={busy === scene.id} onClick={() => run(scene.id, () => post<JobDto>(`/api/jobs/${job.id}/retry`, { sceneId: scene.id }))}>
                            Retry scene
                          </Button>
                        )}
                      </div>
                    </div>
                    {scene.narration && <p className="mt-2 text-sm text-muted"><span className="text-[11px] font-semibold uppercase text-faint">Narration </span>{scene.narration}</p>}
                    <p className="mt-1 text-sm text-muted"><span className="text-[11px] font-semibold uppercase text-faint">Visual prompt </span>{scene.visualPrompt}</p>
                    <dl className="mono mt-2 grid gap-1 text-[11px] text-faint sm:grid-cols-2">
                      {scene.camera && <div>camera: {scene.camera}</div>}
                      {scene.lighting && <div>lighting: {scene.lighting}</div>}
                      {scene.environment && <div>environment: {scene.environment}</div>}
                      {scene.characters && <div>characters: {scene.characters}</div>}
                      {scene.continuity && <div className="sm:col-span-2">continuity: {scene.continuity}</div>}
                      {scene.veoOperationId && <div className="sm:col-span-2 break-all">operation: {scene.veoOperationId}</div>}
                    </dl>
                    {scene.errorMessage && <div className="mt-2"><ErrorState message={scene.errorMessage} detail={scene.errorDetail} compact /></div>}
                    {scene.asset && (
                      <div className="mt-3 max-w-[220px]">
                        <VideoPlayer asset={scene.asset} aspectRatio={job.aspectRatio} title={`Scene ${scene.sceneIndex + 1}`} />
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card>
            <Label className="mb-3">Progress</Label>
            <StageChecklist steps={job.stages} />
          </Card>
          <Card>
            <Label className="mb-3">Cost</Label>
            <CostPair estimated={job.cost.estimatedUsd} actual={job.cost.actualUsd} actualLabel={job.cost.veoActualIsDurationBased ? "Recorded" : "Actual"} />
            <div className="mt-3 space-y-2">
              {estimateLines.length > 0 && <CostLines lines={estimateLines.map((l) => ({ label: labelFor(l.category), amountUsd: l.amountUsd, basis: l.basis }))} />}
              {actualLines.length > 0 && <CostLines actual lines={actualLines.map((l) => ({ label: labelFor(l.category), amountUsd: l.amountUsd, basis: l.basis }))} />}
            </div>
          </Card>
          <Card>
            <Label className="mb-3">Attempts ({job.attempts.length})</Label>
            {job.attempts.length === 0 ? (
              <p className="text-sm text-faint">No external calls yet.</p>
            ) : (
              <ul className="space-y-2">
                {job.attempts.map((a) => (
                  <li key={a.id} className="rounded-lg border border-line bg-bg-elevated px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {a.kind} #{a.attemptNumber}
                      </span>
                      <Badge tone={a.status === "COMPLETED" ? "success" : a.status === "FAILED" ? "danger" : "accent"}>{a.status}</Badge>
                    </div>
                    <p className="mono mt-1 text-faint">
                      {a.provider}
                      {a.model ? ` · ${a.model}` : ""}
                      {a.inputTokens != null ? ` · ${a.inputTokens}/${a.outputTokens} tok` : ""}
                      {a.actualCost != null ? ` · $${a.actualCost.toFixed(4)}` : ""}
                    </p>
                    <p className="mono text-faint">
                      {new Date(a.startedAt).toLocaleTimeString()}
                      {a.completedAt ? ` → ${new Date(a.completedAt).toLocaleTimeString()}` : ""}
                    </p>
                    {a.errorMessage && <p className="mt-1 text-danger">{a.errorMessage}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{label}</dt>
      <dd className="mt-0.5 text-muted">{value}</dd>
    </div>
  );
}
