"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { UploadIcon } from "@/components/ui/icons";
import { api, describeError } from "@/lib/client/api";
import { MAX_UPLOAD_BYTES } from "@/lib/config/models";
import type { SourceDto } from "@/lib/domain/dto";

interface Props {
  /** Called with the extracted source instead of navigating away, so a page can show the next step inline. */
  onExtracted?: (source: SourceDto) => void;
}

// Document upload only for now — WordPress/YouTube extraction still works
// server-side (lib/extraction/wordpress.ts, lib/extraction/youtube.ts,
// POST /api/sources/url) and can be surfaced again later without changes there.
export function SourceSelector({ onExtracted }: Props = {}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function submit() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      if (file.size > MAX_UPLOAD_BYTES) throw new Error("That file is larger than the 20 MB limit for this POC.");
      const form = new FormData();
      form.append("file", file);
      const source = await api<SourceDto>("/api/sources/upload", { method: "POST", body: form });
      if (onExtracted) onExtracted(source);
      else router.push(`/sources/${source.id}`);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) setFile(dropped);
  }

  return (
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
            <span className="font-medium">{file.name}</span> <span className="text-faint">· {(file.size / 1024).toFixed(0)} KB</span>
          </p>
        ) : (
          <p className="text-sm text-muted">Drag a document here, or choose one</p>
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.docx,.txt,.md,.markdown"
          className="sr-only"
          aria-label="Choose a document"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
          {file ? "Choose a different file" : "Choose file"}
        </Button>
        <p className="text-xs text-faint">PDF, DOCX, TXT or Markdown, up to 20 MB. Text is extracted locally — no AI runs yet.</p>
      </div>

      {error && <div className="mt-4"><ErrorState message={error.message} detail={error.detail} compact /></div>}

      <div className="mt-5 flex items-center justify-between gap-3">
        <p className="text-xs text-faint">Analysis and generation only start when you ask for them.</p>
        <Button variant="primary" size="lg" loading={busy} onClick={submit} disabled={!file}>
          {busy ? "Extracting content…" : "Extract content"}
        </Button>
      </div>
    </div>
  );
}
