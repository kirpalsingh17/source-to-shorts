"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/Button";
import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { ChoiceGroup, TextArea } from "@/components/ui/Field";
import { SparkIcon, UploadIcon, XIcon } from "@/components/ui/icons";
import { ExistingVideoPicker } from "@/components/source/ExistingVideoPicker";
import { PromptExamples, type PromptExample } from "@/components/source/PromptExamples";
import { api, describeError } from "@/lib/client/api";
import { ASPECT_RATIOS, CLIP_DURATIONS, MAX_UPLOAD_BYTES, RESOLUTIONS } from "@/lib/config/models";
import type { BatchDto } from "@/lib/domain/dto";

const ACCEPTED = "video/mp4,video/quicktime,video/webm";

const EXAMPLES: PromptExample[] = [
  { label: "Change the sky", prompt: "Make the sky purple at sunset. Keep everything else the same." },
  { label: "Add weather", prompt: "Add gentle falling snow throughout the scene." },
  { label: "Change lighting", prompt: "Change the lighting to warm golden hour, soft and glowing." },
  { label: "Add an action", prompt: "Make the subject smile and wave at the camera." },
];

interface Props {
  videoModel: string;
  aiMode: "real" | "demo";
}

type EditSource = "upload" | "existing";
type OutputMode = "keep" | "different";

/**
 * Edit an existing video — either one you upload fresh, or one this app
 * already generated (continued via multi-turn chaining, no re-upload).
 * No document, no plan-writing call: your instructions ARE the edit prompt.
 *
 * "Output it differently" is not a true edit: the video model rejects an
 * explicit duration/aspect_ratio on any request with a video in its input,
 * so that path pulls one frame from the source and starts a fresh
 * image-to-video generation from it instead (see directGenerationService.ts
 * #createVideoEditFromUpload/#createVideoEditFromExisting `reformat`).
 *
 * "Keep it the same" is force-disabled for uploads: true-editing a freshly
 * uploaded video requires Google's Files-API-upload-then-reference-by-uri
 * path, which is currently broken on their backend for any video (returns
 * "400 Unsupported file uri: blobstore://..." regardless of prompt) -
 * confirmed live. "One of my videos" is unaffected since it chains via
 * previous_interaction_id instead of uploading anything. Revisit this once
 * that's confirmed fixed - see character_reference_scope.md memory.
 */
export function VideoEditForm({ videoModel, aiMode }: Props) {
  const router = useRouter();
  const [editSource, setEditSource] = useState<EditSource>("existing");
  const [prompt, setPrompt] = useState("");
  const [outputMode, setOutputMode] = useState<OutputMode>("keep");
  const [duration, setDuration] = useState(8);
  const [aspectRatio, setAspectRatio] = useState("16:9");
  const [resolution, setResolution] = useState("720p");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  // upload sub-mode
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [characterImage, setCharacterImage] = useState<File | null>(null);
  const characterInputRef = useRef<HTMLInputElement>(null);

  // existing sub-mode
  const [sourceJobId, setSourceJobId] = useState("");

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) setFile(dropped);
  }

  const canSubmit = prompt.trim() && (editSource === "upload" ? Boolean(file) : Boolean(sourceJobId));

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const reformat = outputMode === "different";
      let batch: BatchDto;
      if (editSource === "upload") {
        if (file!.size > MAX_UPLOAD_BYTES) throw new Error("That video is larger than the 20 MB limit for this POC.");
        const form = new FormData();
        form.append("file", file!);
        form.append("prompt", prompt);
        form.append("videoModel", videoModel);
        if (reformat) {
          form.append("reformat", "true");
          form.append("requestedDuration", String(duration));
          form.append("aspectRatio", aspectRatio);
          form.append("resolution", resolution);
        }
        if (characterImage && !reformat) form.append("characterImage", characterImage);
        batch = await api<BatchDto>("/api/videos/edit-upload", { method: "POST", body: form });
      } else {
        const form = new FormData();
        form.append("prompt", prompt);
        form.append("sourceJobId", sourceJobId);
        form.append("videoModel", videoModel);
        if (reformat) {
          form.append("reformat", "true");
          form.append("requestedDuration", String(duration));
          form.append("aspectRatio", aspectRatio);
          form.append("resolution", resolution);
        }
        if (characterImage && !reformat) form.append("characterImage", characterImage);
        batch = await api<BatchDto>("/api/videos/edit-existing", { method: "POST", body: form });
      }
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
        <p className="text-sm text-muted">Applying your edit…</p>
        <p className="text-xs text-faint">This can take up to a minute.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ChoiceGroup
        label="Video to edit"
        value={editSource}
        options={[
          { value: "existing", label: "One of my videos" },
          { value: "upload", label: "Upload a video" },
        ]}
        onChange={(v) => {
          setEditSource(v as EditSource);
          // True editing of a freshly uploaded video is currently broken on
          // Google's side (see the component doc comment) - force the only
          // working option for uploads instead of offering a choice that
          // always fails.
          if (v === "upload") setOutputMode("different");
        }}
      />

      {editSource === "existing" ? (
        <ExistingVideoPicker value={sourceJobId} onChange={setSourceJobId} emptyHint="finish one first, or upload a video to edit instead" />
      ) : (
        <div className="card p-5 sm:p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
              dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-bg-elevated"
            }`}
          >
            <UploadIcon className="h-6 w-6 text-accent-text" />
            {file ? (
              <p className="text-sm text-ink">
                <span className="font-medium">{file.name}</span> <span className="text-faint">· {(file.size / 1024 / 1024).toFixed(1)} MB</span>
              </p>
            ) : (
              <p className="text-sm text-muted">Drag a video here, or choose one</p>
            )}
            <input ref={inputRef} type="file" accept={ACCEPTED} className="sr-only" aria-label="Choose a video" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
              {file ? "Choose a different video" : "Choose video"}
            </Button>
            <p className="text-xs text-faint">MP4, MOV or WEBM, up to 20 MB, 10 sec or less.</p>
          </div>
        </div>
      )}

      {/* outputMode "keep" is only reachable for editSource "existing" now - see the ChoiceGroup onChange above. */}
      {outputMode === "keep" && Boolean(sourceJobId) && (
        <div className="card p-5 sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">Add a character (optional)</p>
          <p className="mt-1 text-xs text-faint">
            Upload a photo and describe what that character should do — the video model introduces them into the video. This adds a character; it
            doesn&rsquo;t retroactively replace anyone already in the existing footage.
          </p>
          <div className="mt-2 flex items-center gap-3">
            {characterImage ? (
              <div className="flex items-center gap-2 rounded-lg border border-line bg-bg-elevated py-1.5 pl-3 pr-2">
                <span className="max-w-[10rem] truncate text-xs text-ink">{characterImage.name}</span>
                <button type="button" aria-label="Remove character photo" onClick={() => setCharacterImage(null)} className="text-faint hover:text-ink">
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <Button variant="secondary" size="sm" icon={<UploadIcon />} onClick={() => characterInputRef.current?.click()}>
                Choose a photo
              </Button>
            )}
            <input
              ref={characterInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label="Choose a character photo"
              onChange={(e) => setCharacterImage(e.target.files?.[0] ?? null)}
            />
          </div>
        </div>
      )}

      <TextArea
        label="What should change?"
        rows={4}
        placeholder="e.g. Make the sky purple at sunset. Keep everything else the same."
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        hint={
          outputMode === "keep"
            ? "The edited video keeps the same length and shape as the source."
            : "A frame from the source video seeds a fresh generation at the settings below — not a true edit, since the video model can't change length/format mid-edit."
        }
      />

      <PromptExamples examples={EXAMPLES} onSelect={setPrompt} />

      {editSource === "existing" ? (
        <ChoiceGroup
          label="Output"
          value={outputMode}
          options={[
            { value: "keep", label: "Keep it the same" },
            { value: "different", label: "Output it differently" },
          ]}
          onChange={(v) => setOutputMode(v as OutputMode)}
        />
      ) : (
        <InlineNotice>
          True editing of a freshly uploaded video is currently failing due to a known Google API issue, so this always renders as a fresh video at the
          settings below. If the video you want to edit is already in your History, use &ldquo;One of my videos&rdquo; instead to keep its exact
          length/format.
        </InlineNotice>
      )}

      {outputMode === "different" && (
        <div className="grid gap-5 sm:grid-cols-2">
          <ChoiceGroup label="Length" value={duration} options={CLIP_DURATIONS.map((d) => ({ value: d, label: `${d} sec` }))} onChange={setDuration} />
          <ChoiceGroup label="Format" value={aspectRatio} options={ASPECT_RATIOS.map((a) => ({ value: a, label: a === "9:16" ? "9:16 vertical" : "16:9 wide" }))} onChange={setAspectRatio} />
          <ChoiceGroup
            label="Resolution"
            value={resolution}
            options={RESOLUTIONS.map((r) => ({ value: r, label: r === "4k" ? "4K" : r }))}
            onChange={setResolution}
            className="sm:col-span-2"
          />
        </div>
      )}

      {error && <ErrorState message={error.message} detail={error.detail} />}
      {aiMode === "demo" && <InlineNotice tone="warning">Demo mode: this runs the real pipeline with a placeholder clip. Nothing is charged.</InlineNotice>}

      <Button variant="primary" size="lg" className="w-full" icon={<SparkIcon />} onClick={submit} disabled={!canSubmit}>
        Apply edit
      </Button>
      <p className="text-center text-xs text-faint">This creates a new, separate video — the original is never changed.</p>
    </div>
  );
}
