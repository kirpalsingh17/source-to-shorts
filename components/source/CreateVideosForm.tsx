"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { CostLines } from "@/components/cost/CostBreakdown";
import { Button } from "@/components/ui/Button";
import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { ChoiceGroup, TextArea } from "@/components/ui/Field";
import { SparkIcon } from "@/components/ui/icons";
import { ContextFields } from "@/components/source/ContextFields";
import { describeError, post } from "@/lib/client/api";
import { ASPECT_RATIOS, CLIP_DURATIONS, RESOLUTIONS } from "@/lib/config/models";
import { GENERAL_PLATFORM_ID, PLATFORM_PRESETS, getPlatformPreset } from "@/lib/config/platforms";
import type { BatchDto } from "@/lib/domain/dto";
import { estimateBatchCost, formatUsd, type PricingConfig } from "@/lib/pricing/pricing";

const EXAMPLES = [
  "Explain this for complete beginners",
  "Focus on the most surprising stat",
  "Keep the language simple",
  "Make the hook stronger",
  "Target small business owners",
];

interface Props {
  sourceId: string;
  defaults: { aspectRatio: string; resolution: string; targetDuration: number; videoModel: string };
  pricing: PricingConfig;
  sourceChars: number;
  /** Sources longer than this are condensed in one extra AI call before planning — see lib/config/env.ts#getCondenseThresholdChars. */
  condenseThresholdChars: number;
  aiMode: "real" | "demo";
}

/**
 * Create exactly one video from one free-text description, in a SINGLE
 * OpenAI call (lib/services/singleVideoService.ts) — no separate
 * analyze/concepts/plan steps to show progress for, just one short wait.
 * Want it longer afterward? Extend it from the finished video instead of
 * picking a longer length up front (see JobDetails' "Extend video").
 */
export function CreateVideosForm({ sourceId, defaults, pricing, sourceChars, condenseThresholdChars, aiMode }: Props) {
  const router = useRouter();
  const [context, setContext] = useState("");
  const [category, setCategory] = useState("");
  const [style, setStyle] = useState("");
  const [platform, setPlatform] = useState(GENERAL_PLATFORM_ID);
  const [duration, setDuration] = useState(defaults.targetDuration);
  const [aspectRatio, setAspectRatio] = useState(defaults.aspectRatio);
  const [resolution, setResolution] = useState(defaults.resolution);
  // Only one video model exists (Gemini Omni Flash) - nothing to pick.
  const videoModel = defaults.videoModel;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  function changePlatform(id: string) {
    setPlatform(id);
    // A named platform sets a sensible aspect ratio + resolution by default —
    // still just a starting point, Format/Resolution below stay editable.
    const preset = getPlatformPreset(id);
    if (preset && preset.id !== GENERAL_PLATFORM_ID) {
      setAspectRatio(preset.aspectRatio);
      setResolution(preset.resolution);
    }
  }

  const selectedPlatform = getPlatformPreset(platform);

  const estimate = estimateBatchCost(pricing, [{ videoModel, resolution, sceneDurations: [duration], sourceChars }]);

  async function submit() {
    if (!context.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const batch = await post<BatchDto>(`/api/sources/${sourceId}/single-video`, {
        context,
        platform: platform === GENERAL_PLATFORM_ID ? null : platform,
        category: category || null,
        style: style || null,
        requestedDuration: duration,
        aspectRatio,
        resolution,
        videoModel,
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
        <p className="text-sm text-muted">Creating your video — one AI call reads the source, picks the angle and writes the full scene plan.</p>
        <p className="text-xs text-faint">This can take up to a minute.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ContextFields category={category} onCategoryChange={setCategory} style={style} onStyleChange={setStyle} />

      <TextArea
        label="What video do you want?"
        rows={5}
        placeholder="e.g. Explain this for complete beginners, busting the most surprising myth. Keep the tone upbeat."
        value={context}
        onChange={(e) => setContext(e.target.value)}
        hint={
          <span className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" className="rounded-md bg-bg-elevated px-2 py-0.5 text-[11px] text-muted hover:text-ink" onClick={() => setContext((v) => (v ? `${v}\n${ex}` : ex))}>
                {ex}
              </button>
            ))}
          </span>
        }
      />

      <ChoiceGroup
        label="Platform"
        value={platform}
        options={PLATFORM_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
        onChange={changePlatform}
        hint={
          selectedPlatform && selectedPlatform.id !== GENERAL_PLATFORM_ID
            ? `Format and tone are tailored for ${selectedPlatform.label}: “${selectedPlatform.guidance}” Format/resolution below are set as a starting point — change them if you like.`
            : "Pick a platform to tailor format and tone, or leave it general and set format manually below."
        }
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <ChoiceGroup
          label="Length"
          value={duration}
          options={CLIP_DURATIONS.map((d) => ({ value: d, label: `${d} sec` }))}
          onChange={setDuration}
          hint="One AI-generated clip. Want it longer? Extend it from the finished video instead of starting longer."
        />
        <ChoiceGroup label="Format" value={aspectRatio} options={ASPECT_RATIOS.map((a) => ({ value: a, label: a === "9:16" ? "9:16 vertical" : "16:9 wide" }))} onChange={setAspectRatio} />
        <ChoiceGroup
          label="Resolution"
          value={resolution}
          options={RESOLUTIONS.map((r) => ({ value: r, label: r === "4k" ? "4K" : r }))}
          onChange={setResolution}
        />
      </div>

      <p className="rounded-xl border border-line bg-bg-elevated px-3.5 py-2.5 text-sm text-muted">
        You&rsquo;ll get <span className="font-semibold text-ink">1 video</span>, <span className="font-semibold text-ink">{duration} sec</span> long.
        {selectedPlatform && selectedPlatform.id !== GENERAL_PLATFORM_ID && (
          <>
            {" "}
            Written and shot for <span className="font-semibold text-ink">{selectedPlatform.label}</span>.
          </>
        )}
      </p>

      <CostLines title={`Estimated cost: ${formatUsd(estimate.totalUsd, { approx: true })}`} showTotal={false} lines={estimate.perJob[0]?.lines ?? []} />

      {sourceChars > condenseThresholdChars && <InlineNotice>This is a long source, so it may take a little longer to process.</InlineNotice>}
      {error && <ErrorState message={error.message} detail={error.detail} />}
      {aiMode === "demo" && <InlineNotice tone="warning">Demo mode: this runs the real pipeline with placeholder content and clips. Nothing is charged.</InlineNotice>}

      <Button variant="primary" size="lg" className="w-full" icon={<SparkIcon />} onClick={submit} disabled={!context.trim()}>
        Create video
      </Button>
      <p className="text-center text-xs text-faint">One AI call writes the plan. You&rsquo;ll review and confirm before anything renders.</p>
    </div>
  );
}
