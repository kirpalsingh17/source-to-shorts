"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { CostLines } from "@/components/cost/CostBreakdown";
import { Button } from "@/components/ui/Button";
import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { ChoiceGroup, TextArea } from "@/components/ui/Field";
import { SparkIcon } from "@/components/ui/icons";
import { ContextFields } from "@/components/source/ContextFields";
import { PromptExamples, type PromptExample } from "@/components/source/PromptExamples";
import { api, describeError } from "@/lib/client/api";
import { ASPECT_RATIOS, CLIP_DURATIONS, RESOLUTIONS } from "@/lib/config/models";
import type { BatchDto } from "@/lib/domain/dto";
import { estimateBatchCost, formatUsd, type PricingConfig } from "@/lib/pricing/pricing";

const EXAMPLES: PromptExample[] = [
  { label: "Playful puppy", prompt: "A golden retriever puppy chasing bubbles in a sunlit backyard, slow motion, warm afternoon light, playful and joyful mood." },
  { label: "Cozy coffee shot", prompt: "A steaming cup of coffee on a wooden table by a rainy window, soft morning light, camera slowly pushes in, cozy autumn mood." },
  { label: "Neon city street", prompt: "A neon-lit city street at night, rain-slicked pavement reflecting signs, a lone figure walking away from camera, cinematic noir style." },
  { label: "Baking bread", prompt: "Close-up of hands kneading bread dough on a floured countertop, warm kitchen lighting, satisfying tactile motion." },
];

interface Props {
  defaults: { aspectRatio: string; resolution: string; targetDuration: number; videoModel: string };
  pricing: PricingConfig;
  aiMode: "real" | "demo";
}

/** Generate one video straight from a text prompt — no document, no OpenAI call at all. */
export function DirectPromptForm({ defaults, pricing, aiMode }: Props) {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [category, setCategory] = useState("");
  const [style, setStyle] = useState("");
  const [duration, setDuration] = useState(defaults.targetDuration);
  const [aspectRatio, setAspectRatio] = useState(defaults.aspectRatio);
  const [resolution, setResolution] = useState(defaults.resolution);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  const estimate = estimateBatchCost(pricing, [{ videoModel: defaults.videoModel, resolution, sceneDurations: [duration], sourceChars: 0 }]);

  async function submit() {
    if (!prompt.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const batch = await api<BatchDto>("/api/videos/text-to-video", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          requestedDuration: duration,
          aspectRatio,
          resolution,
          videoModel: defaults.videoModel,
          category: category || null,
          style: style || null,
        }),
      });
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
        <p className="text-sm text-muted">Generating your video…</p>
        <p className="text-xs text-faint">This can take up to a minute.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ContextFields category={category} onCategoryChange={setCategory} style={style} onStyleChange={setStyle} />

      <TextArea
        label="What do you want to see?"
        rows={5}
        placeholder="e.g. A marble rolling fast on a chain reaction style track, continuous smooth shot, warm cinematic lighting."
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        hint="Sent to the video model as written (plus your category/style above, if set) — no document, no AI planning step in between."
      />

      <PromptExamples examples={EXAMPLES} onSelect={setPrompt} />

      <div className="grid gap-5 sm:grid-cols-2">
        <ChoiceGroup label="Length" value={duration} options={CLIP_DURATIONS.map((d) => ({ value: d, label: `${d} sec` }))} onChange={setDuration} />
        <ChoiceGroup label="Format" value={aspectRatio} options={ASPECT_RATIOS.map((a) => ({ value: a, label: a === "9:16" ? "9:16 vertical" : "16:9 wide" }))} onChange={setAspectRatio} />
        <ChoiceGroup label="Resolution" value={resolution} options={RESOLUTIONS.map((r) => ({ value: r, label: r === "4k" ? "4K" : r }))} onChange={setResolution} className="sm:col-span-2" />
      </div>

      <CostLines title={`Estimated cost: ${formatUsd(estimate.totalUsd, { approx: true })}`} showTotal={false} lines={estimate.perJob[0]?.lines ?? []} />

      {error && <ErrorState message={error.message} detail={error.detail} />}
      {aiMode === "demo" && <InlineNotice tone="warning">Demo mode: this runs the real pipeline with a placeholder clip. Nothing is charged.</InlineNotice>}

      <Button variant="primary" size="lg" className="w-full" icon={<SparkIcon />} onClick={submit} disabled={!prompt.trim()}>
        Generate video
      </Button>
      <p className="text-center text-xs text-faint">No document, no analysis, no planning call — generation starts as soon as you confirm the plan.</p>
    </div>
  );
}
