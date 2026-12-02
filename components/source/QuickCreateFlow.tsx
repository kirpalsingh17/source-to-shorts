"use client";

import { useState } from "react";

import type { ComponentType, SVGProps } from "react";

import { SourceStatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { ChoiceGroup } from "@/components/ui/Field";
import { DocIcon, ExtendIcon, FilmIcon, ImageIcon, RefreshIcon } from "@/components/ui/icons";
import { describeError, post } from "@/lib/client/api";
import type { SourceDto } from "@/lib/domain/dto";
import type { PricingConfig } from "@/lib/pricing/pricing";
import { CreateVideosForm } from "./CreateVideosForm";
import { DirectPromptForm } from "./DirectPromptForm";
import { ExtendVideoForm } from "./ExtendVideoForm";
import { ImageToVideoForm } from "./ImageToVideoForm";
import { SourceSelector } from "./SourceSelector";
import { SourceTypeIcon, sourceTypeLabel } from "./SourceTypeIcon";
import { VideoEditForm } from "./VideoEditForm";

interface Props {
  defaults: { aspectRatio: string; resolution: string; targetDuration: number; videoModel: string };
  pricing: PricingConfig;
  condenseThresholdChars: number;
  aiMode: "real" | "demo";
}

type Method = "text_to_video" | "image_to_video" | "video_reference" | "extend";
type TextSubMode = "document" | "direct";

const METHODS: { value: Method; label: string; description: string; icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { value: "text_to_video", label: "Text to video", description: "Generate a new video from a document or a written prompt.", icon: DocIcon },
  { value: "image_to_video", label: "Image to video", description: "Generate a new video from 1-3 reference images.", icon: ImageIcon },
  {
    value: "video_reference",
    label: "New video from a video reference",
    description: "Generate a new, separate video using one of your own videos (or one you upload) as a starting point. The original video is never changed.",
    icon: FilmIcon,
  },
  {
    value: "extend",
    label: "Extend a video",
    description: "Add one more scene directly onto an existing video, making that same video longer — this is not a new video.",
    icon: ExtendIcon,
  },
];

/**
 * The whole primary journey in one place. A method picker decides how the
 * video gets made — see each option's own description in METHODS above for
 * exactly what it does. The two that sound similar are deliberately
 * distinguished by what they produce, not just by name: "New video from a
 * video reference" always creates a separate result (VideoEditForm /
 * directGenerationService.ts) while "Extend a video" grows the SAME video in
 * place (ExtendVideoForm / lib/services/extendService.ts) - same mechanism
 * as the "Extend video" button on a job's own details page.
 */
export function QuickCreateFlow({ defaults, pricing, condenseThresholdChars, aiMode }: Props) {
  const [method, setMethod] = useState<Method>("text_to_video");
  const [textSubMode, setTextSubMode] = useState<TextSubMode>("document");
  const [source, setSource] = useState<SourceDto | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<{ message: string; detail?: string } | null>(null);

  const methodPicker = (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">Creation method</p>
      <div role="radiogroup" aria-label="Creation method" className="space-y-2">
        {METHODS.map((m) => {
          const active = m.value === method;
          const Icon = m.icon;
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                setMethod(m.value);
                setSource(null);
              }}
              className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                active ? "border-accent bg-accent-soft" : "border-line bg-bg-elevated hover:border-line-strong"
              }`}
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${active ? "bg-accent text-accent-ink" : "bg-panel-hover text-muted"}`}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="flex flex-col gap-0.5 pt-0.5">
                <span className={`text-sm font-medium ${active ? "text-accent-text" : "text-ink"}`}>{m.label}</span>
                <span className="text-xs text-muted">{m.description}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  if (method === "image_to_video") {
    return (
      <div className="space-y-6">
        {methodPicker}
        <ImageToVideoForm defaults={defaults} pricing={pricing} aiMode={aiMode} />
      </div>
    );
  }

  if (method === "video_reference") {
    return (
      <div className="space-y-6">
        {methodPicker}
        <VideoEditForm videoModel={defaults.videoModel} aiMode={aiMode} />
      </div>
    );
  }

  if (method === "extend") {
    return (
      <div className="space-y-6">
        {methodPicker}
        <ExtendVideoForm aiMode={aiMode} />
      </div>
    );
  }

  const textSubModePicker = (
    <ChoiceGroup
      label="Source"
      value={textSubMode}
      options={[
        { value: "document", label: "From a document" },
        { value: "direct", label: "Direct prompt (skip planning)" },
      ]}
      onChange={(v) => { setTextSubMode(v as TextSubMode); setSource(null); }}
      hint={textSubMode === "direct" ? "No document, no analysis, no OpenAI call — your text goes straight to the video model." : undefined}
    />
  );

  if (textSubMode === "direct") {
    return (
      <div className="space-y-6">
        {methodPicker}
        {textSubModePicker}
        <DirectPromptForm defaults={defaults} pricing={pricing} aiMode={aiMode} />
      </div>
    );
  }

  if (!source) {
    return (
      <div className="space-y-6">
        {methodPicker}
        {textSubModePicker}
        <SourceSelector onExtracted={setSource} />
      </div>
    );
  }

  async function retryExtraction() {
    setRetrying(true);
    setRetryError(null);
    try {
      setSource(await post<SourceDto>(`/api/sources/${source!.id}/extract`));
    } catch (e) {
      setRetryError(describeError(e));
    } finally {
      setRetrying(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text">
            <SourceTypeIcon type={source.sourceType} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink">{source.title}</p>
            <p className="text-xs text-faint">
              {sourceTypeLabel(source.sourceType)} · {source.wordCount.toLocaleString()} words
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SourceStatusPill status={source.status} />
          <Button variant="ghost" size="sm" onClick={() => setSource(null)}>
            Use a different source
          </Button>
        </div>
      </div>

      {source.status === "FAILED" ? (
        <div className="space-y-3">
          <ErrorState
            title="Extraction failed"
            message={source.errorMessage ?? "We couldn't extract content from this source."}
            detail={source.errorDetail}
            actions={
              source.sourceType !== "DOCUMENT" ? (
                <Button size="sm" variant="secondary" icon={<RefreshIcon />} loading={retrying} onClick={retryExtraction}>
                  Retry extraction
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setSource(null)}>
                  Upload a different file
                </Button>
              )
            }
          />
          {retryError && <ErrorState message={retryError.message} detail={retryError.detail} compact />}
        </div>
      ) : (
        <CreateVideosForm
          sourceId={source.id}
          defaults={defaults}
          pricing={pricing}
          sourceChars={source.characterCount}
          condenseThresholdChars={condenseThresholdChars}
          aiMode={aiMode}
        />
      )}
    </div>
  );
}
