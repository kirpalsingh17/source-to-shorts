"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Select, TextArea, TextInput } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { PlusIcon, TrashIcon } from "@/components/ui/icons";
import { CLIP_DURATIONS, MAX_SCENES_PER_VIDEO } from "@/lib/config/models";
import { describeError, patch } from "@/lib/client/api";
import type { JobDto } from "@/lib/domain/dto";
import type { VideoPlanOutput } from "@/lib/validation/schemas";

interface Props {
  job: JobDto | null;
  onClose: () => void;
  onSaved: (job: JobDto) => void;
}

const TRANSITIONS = ["cut", "dissolve", "whip", "fade"];

export function VideoPlanEditor({ job, onClose, onSaved }: Props) {
  const [plan, setPlan] = useState<VideoPlanOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  useEffect(() => {
    setPlan(job?.plan ? structuredClone(job.plan.data) : null);
    setError(null);
  }, [job]);

  if (!job || !plan) return null;

  const durations = CLIP_DURATIONS;
  const total = plan.scenes.reduce((s, sc) => s + sc.duration, 0);
  const set = <K extends keyof VideoPlanOutput>(key: K, value: VideoPlanOutput[K]) => setPlan({ ...plan, [key]: value });
  const setScene = (i: number, changes: Partial<VideoPlanOutput["scenes"][number]>) =>
    setPlan({ ...plan, scenes: plan.scenes.map((s, idx) => (idx === i ? { ...s, ...changes } : s)) });

  function addScene() {
    if (plan!.scenes.length >= MAX_SCENES_PER_VIDEO) return;
    const n = plan!.scenes.length + 1;
    setPlan({
      ...plan!,
      scenes: [
        ...plan!.scenes,
        {
          id: `scene_${n}`,
          duration: durations[durations.length - 1],
          title: `Scene ${n}`,
          narration: "",
          visualDirection: "",
          onScreenText: null,
          transition: "cut",
          visualPrompt: plan!.visualDirection || plan!.visualStyle,
          camera: "medium shot",
          lighting: plan!.visualStyle,
          environment: plan!.visualStyle,
          characters: "",
          continuity: plan!.styleBible,
        },
      ],
    });
  }

  function removeScene(i: number) {
    if (plan!.scenes.length <= 1) return;
    setPlan({ ...plan!, scenes: plan!.scenes.filter((_, idx) => idx !== i) });
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await patch<JobDto>(`/api/jobs/${job!.id}/plan`, plan));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      size="xl"
      title={`Edit plan · Video ${job.position}`}
      description="Your edits are saved as the current plan and will be used exactly as written. Regenerating later would replace them."
      onClose={onClose}
      footer={
        <>
          <span className="mono mr-auto text-xs text-faint">
            {plan.scenes.length} scenes · {total} sec planned · target {job.requestedDuration} sec
          </span>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Save plan
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <TextInput label="Title" value={plan.title} onChange={(e) => set("title", e.target.value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label="Tone" value={plan.tone} onChange={(e) => set("tone", e.target.value)} />
          <TextInput label="Visual style" value={plan.visualStyle} onChange={(e) => set("visualStyle", e.target.value)} />
        </div>
        <TextArea label="Hook (first spoken line)" rows={2} value={plan.hook} onChange={(e) => set("hook", e.target.value)} />
        <TextArea label="Narrative" rows={3} value={plan.narrative} onChange={(e) => set("narrative", e.target.value)} />
        <TextArea label="Full script / narration" rows={5} value={plan.script} onChange={(e) => set("script", e.target.value)} hint="Reference for the whole video. Per-scene narration below is what each clip actually says." />
        <TextArea label="Overall visual direction" rows={2} value={plan.visualDirection} onChange={(e) => set("visualDirection", e.target.value)} />
        <TextInput label="Call to action" value={plan.cta} onChange={(e) => set("cta", e.target.value)} />

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">Scenes</p>
            <Button size="sm" variant="secondary" icon={<PlusIcon />} onClick={addScene} disabled={plan.scenes.length >= MAX_SCENES_PER_VIDEO}>
              Add scene
            </Button>
          </div>
          {plan.scenes.map((scene, i) => (
            <fieldset key={i} className="space-y-3 rounded-xl border border-line bg-bg-elevated p-4">
              <legend className="px-1 text-xs font-semibold text-accent-text">Scene {i + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-[1fr_120px_130px_auto]">
                <TextInput label="Title" value={scene.title} onChange={(e) => setScene(i, { title: e.target.value })} />
                <Select label="Duration" value={scene.duration} onChange={(e) => setScene(i, { duration: Number(e.target.value) })}>
                  {durations.map((d) => (
                    <option key={d} value={d}>
                      {d} sec
                    </option>
                  ))}
                </Select>
                <Select label="Transition" value={scene.transition} onChange={(e) => setScene(i, { transition: e.target.value })}>
                  {TRANSITIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
                <div className="flex items-end">
                  <Button size="sm" variant="ghost" className="text-danger" icon={<TrashIcon />} onClick={() => removeScene(i)} disabled={plan.scenes.length <= 1} aria-label={`Remove scene ${i + 1}`} />
                </div>
              </div>
              <TextArea label="Narration (what is said)" rows={2} value={scene.narration} onChange={(e) => setScene(i, { narration: e.target.value })} />
              <TextArea label="Visual direction (what is seen)" rows={2} value={scene.visualDirection} onChange={(e) => setScene(i, { visualDirection: e.target.value })} />
              <TextArea
                label="Video prompt (sent to the video model as-is)"
                rows={2}
                value={scene.visualPrompt}
                onChange={(e) => setScene(i, { visualPrompt: e.target.value })}
                hint="This is what actually gets generated. Update it if you change the visual direction above."
              />
            </fieldset>
          ))}
        </div>
        {error && <ErrorState message={error.message} detail={error.detail} compact />}
      </div>
    </Modal>
  );
}
