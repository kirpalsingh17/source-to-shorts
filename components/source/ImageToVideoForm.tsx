"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";

import { CostLines } from "@/components/cost/CostBreakdown";
import { Button } from "@/components/ui/Button";
import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { ChoiceGroup, TextArea } from "@/components/ui/Field";
import { PlusIcon, SparkIcon, UploadIcon } from "@/components/ui/icons";
import { ContextFields } from "@/components/source/ContextFields";
import { PromptExamples, type PromptExample } from "@/components/source/PromptExamples";
import { api, describeError } from "@/lib/client/api";
import { ASPECT_RATIOS, CLIP_DURATIONS, MAX_UPLOAD_BYTES, RESOLUTIONS } from "@/lib/config/models";
import type { BatchDto } from "@/lib/domain/dto";
import { estimateBatchCost, formatUsd, type PricingConfig } from "@/lib/pricing/pricing";

const ACCEPTED = "image/jpeg,image/png,image/webp";

type Mode = "single" | "interpolation" | "reference";

const MODES: { value: Mode; label: string }[] = [
  { value: "single", label: "Single image" },
  { value: "interpolation", label: "First & last frame" },
  { value: "reference", label: "Multiple subjects" },
];

const MODE_HINT: Record<Mode, string> = {
  single: "One image as your starting frame or style guide.",
  interpolation: "Two images — the model animates a smooth transition from the first to the last.",
  reference: "2-3 images of distinct subjects (e.g. a character and an object) combined into one scene.",
};

const MODE_EXAMPLES: Record<Mode, PromptExample[]> = {
  single: [
    { label: "Steam rising", prompt: "The camera slowly zooms in as gentle steam rises from the cup, warm morning light." },
    { label: "Product spin reveal", prompt: "The product slowly rotates on a pedestal under soft studio lighting, catching highlights as it turns." },
    { label: "Portrait comes to life", prompt: "A gentle breeze moves through the hair as the subject blinks and gives a warm, natural smile." },
  ],
  interpolation: [
    { label: "Day to night", prompt: "A smooth cinematic transition from a lush green forest at sunrise to the same forest under a starry night sky." },
    { label: "Season change", prompt: "The scene morphs from a bare winter tree to the same tree in full spring bloom." },
    { label: "Before and after", prompt: "A smooth transition from a messy room to the same room fully organized and tidy." },
  ],
  reference: [
    { label: "Cat with yarn", prompt: "A cat playfully batting at a ball of yarn near a sunlit window." },
    { label: "Chef plating a dish", prompt: "A chef carefully plates the dish on the table, garnishing it with fresh herbs." },
    { label: "Two products together", prompt: "Both products are placed side by side on a marble counter, soft natural light highlighting their details." },
  ],
};

interface Props {
  defaults: { aspectRatio: string; resolution: string; targetDuration: number; videoModel: string };
  pricing: PricingConfig;
  aiMode: "real" | "demo";
}

/** Generate one video directly from 1-3 reference images + prompt — no document, no plan, one direct generation call. */
export function ImageToVideoForm({ defaults, pricing, aiMode }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("single");
  const [images, setImages] = useState<(File | null)[]>([null]);
  const [prompt, setPrompt] = useState("");
  const [category, setCategory] = useState("");
  const [style, setStyle] = useState("");
  const [duration, setDuration] = useState(defaults.targetDuration);
  const [aspectRatio, setAspectRatio] = useState(defaults.aspectRatio);
  const [resolution, setResolution] = useState(defaults.resolution);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  const estimate = estimateBatchCost(pricing, [{ videoModel: defaults.videoModel, resolution, sceneDurations: [duration], sourceChars: 0 }]);

  function changeMode(next: Mode) {
    setMode(next);
    setImages(next === "single" ? [null] : [null, null]);
  }

  function setImageAt(i: number, file: File | null) {
    setImages((arr) => arr.map((f, idx) => (idx === i ? file : f)));
  }

  const slotLabels = mode === "single" ? ["Reference image"] : mode === "interpolation" ? ["First frame", "Last frame"] : images.map((_, i) => `Subject ${i + 1}`);
  const requiredCount = mode === "reference" ? 2 : images.length;
  const filledRequired = images.slice(0, requiredCount).every(Boolean);
  const canSubmit = filledRequired && prompt.trim();

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const files = images.filter((f): f is File => f !== null);
      for (const f of files) {
        if (f.size > MAX_UPLOAD_BYTES) throw new Error("Each image must be under the 20 MB limit for this POC.");
      }
      const form = new FormData();
      for (const f of files) form.append("images", f);
      form.append("mode", mode);
      form.append("prompt", prompt);
      form.append("requestedDuration", String(duration));
      form.append("aspectRatio", aspectRatio);
      form.append("resolution", resolution);
      form.append("videoModel", defaults.videoModel);
      if (category) form.append("category", category);
      if (style) form.append("style", style);
      const batch = await api<BatchDto>("/api/videos/image-to-video", { method: "POST", body: form });
      router.push(`/batches/${batch.id}/plans`);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  }

  if (busy) {
    return (
      <div className="space-y-3 py-6 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
        <p className="text-sm text-muted">Generating your video from the image{images.length > 1 ? "s" : ""}…</p>
        <p className="text-xs text-faint">This can take up to a minute.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ChoiceGroup label="Image mode" value={mode} options={MODES} onChange={(v) => changeMode(v as Mode)} hint={MODE_HINT[mode]} />

      <div className="card p-5 sm:p-6">
        <div className={`grid gap-3 ${images.length > 1 ? "sm:grid-cols-2" : ""} ${images.length > 2 ? "md:grid-cols-3" : ""}`}>
          {images.map((file, i) => (
            <ImageSlot key={i} label={slotLabels[i]} file={file} onChange={(f) => setImageAt(i, f)} />
          ))}
        </div>
        {mode === "reference" && images.length < 3 && (
          <Button variant="ghost" size="sm" icon={<PlusIcon />} className="mt-3" onClick={() => setImages((arr) => [...arr, null])}>
            Add a third subject
          </Button>
        )}
        <p className="mt-3 text-xs text-faint">JPEG, PNG or WEBP, up to 20 MB each.</p>
      </div>

      <ContextFields category={category} onCategoryChange={setCategory} style={style} onStyleChange={setStyle} />

      <TextArea
        label="What should happen in the video?"
        rows={4}
        placeholder={
          mode === "interpolation"
            ? "e.g. A smooth cinematic transition from a lush green forest at sunrise to a snowy forest under a starry night sky."
            : mode === "reference"
              ? "e.g. A cat playfully batting at a ball of yarn."
              : "e.g. The camera slowly zooms in as gentle steam rises from the cup, warm morning light."
        }
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        hint="Describe the motion, camera and mood."
      />

      <PromptExamples examples={MODE_EXAMPLES[mode]} onSelect={setPrompt} />

      <div className="grid gap-5 sm:grid-cols-2">
        <ChoiceGroup label="Length" value={duration} options={CLIP_DURATIONS.map((d) => ({ value: d, label: `${d} sec` }))} onChange={setDuration} />
        <ChoiceGroup label="Format" value={aspectRatio} options={ASPECT_RATIOS.map((a) => ({ value: a, label: a === "9:16" ? "9:16 vertical" : "16:9 wide" }))} onChange={setAspectRatio} />
        <ChoiceGroup label="Resolution" value={resolution} options={RESOLUTIONS.map((r) => ({ value: r, label: r === "4k" ? "4K" : r }))} onChange={setResolution} className="sm:col-span-2" />
      </div>

      <CostLines title={`Estimated cost: ${formatUsd(estimate.totalUsd, { approx: true })}`} showTotal={false} lines={estimate.perJob[0]?.lines ?? []} />

      {error && <ErrorState message={error.message} detail={error.detail} />}
      {aiMode === "demo" && <InlineNotice tone="warning">Demo mode: this runs the real pipeline with a placeholder clip. Nothing is charged.</InlineNotice>}

      <Button variant="primary" size="lg" className="w-full" icon={<SparkIcon />} onClick={submit} disabled={!canSubmit}>
        Generate video
      </Button>
      <p className="text-center text-xs text-faint">No document analysis for this mode — generation starts as soon as you confirm the plan.</p>
    </div>
  );
}

function ImageSlot({ label, file, onChange }: { label: string; file: File | null; onChange: (file: File | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) onChange(dropped);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
        dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-bg-elevated"
      }`}
    >
      <UploadIcon className="h-5 w-5 text-accent-text" />
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
      {file ? (
        <p className="truncate text-xs text-ink" title={file.name}>
          <span className="font-medium">{file.name}</span>
        </p>
      ) : (
        <p className="text-xs text-faint">Drag or choose</p>
      )}
      <input ref={inputRef} type="file" accept={ACCEPTED} className="sr-only" aria-label={label} onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
      <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
        {file ? "Change" : "Choose"}
      </Button>
    </div>
  );
}
