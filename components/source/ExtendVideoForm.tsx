"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { ErrorState, InlineNotice } from "@/components/ui/ErrorState";
import { TextArea } from "@/components/ui/Field";
import { SparkIcon } from "@/components/ui/icons";
import { ExistingVideoPicker } from "@/components/source/ExistingVideoPicker";
import { describeError, post } from "@/lib/client/api";
import type { JobDto } from "@/lib/domain/dto";

interface Props {
  aiMode: "real" | "demo";
}

/**
 * Makes one of your own completed videos LONGER, in place — adds one more
 * scene onto the SAME video (same History entry) via Gemini Omni Flash's
 * extend mode, continuing the last clip's presenter/style/continuity. This
 * is NOT a new, separate video (that's "New video from a video reference" —
 * see VideoEditForm) — it mutates the existing job, same as the "Extend
 * video" button on that job's own details page (lib/services/extendService.ts).
 */
export function ExtendVideoForm({ aiMode }: Props) {
  const router = useRouter();
  const [sourceJobId, setSourceJobId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  async function submit() {
    if (!sourceJobId) return;
    setBusy(true);
    setError(null);
    try {
      const job = await post<JobDto>(`/api/jobs/${sourceJobId}/extend`, { instructions: instructions.trim() || null });
      router.push(`/jobs/${job.id}`);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  }

  if (busy) {
    return (
      <div className="space-y-3 py-6 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
        <p className="text-sm text-muted">Adding a new scene onto this video…</p>
        <p className="text-xs text-faint">This can take up to a minute.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ExistingVideoPicker value={sourceJobId} onChange={setSourceJobId} emptyHint="finish one first" />

      <TextArea
        label="Anything specific for the new scene? (optional)"
        rows={3}
        placeholder="e.g. Show the finished product from a different angle."
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        hint="Continues directly from the last clip using the video model's extend mode — same presenter, style and continuity. Adds one 8 sec scene. Leave blank to let it continue naturally."
      />

      {error && <ErrorState message={error.message} detail={error.detail} />}
      {aiMode === "demo" && <InlineNotice tone="warning">Demo mode: this runs the real pipeline with a placeholder clip. Nothing is charged.</InlineNotice>}

      <Button variant="primary" size="lg" className="w-full" icon={<SparkIcon />} onClick={submit} disabled={!sourceJobId}>
        Extend video
      </Button>
      <p className="text-center text-xs text-faint">This makes the video you picked longer — it is not a new, separate video.</p>
    </div>
  );
}
