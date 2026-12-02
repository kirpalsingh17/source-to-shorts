"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { RefreshIcon } from "@/components/ui/icons";
import { describeError, post } from "@/lib/client/api";
import type { SourceDto } from "@/lib/domain/dto";

/** Retry extraction for a failed URL source; a failed document upload needs a fresh file, so send those home. */
export function SourceRetry({ source }: { source: SourceDto }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await post<SourceDto>(`/api/sources/${source.id}/extract`);
      router.refresh();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <ErrorState
        title="Extraction failed"
        message={source.errorMessage ?? "We couldn't extract content from this source."}
        detail={source.errorDetail}
        actions={
          source.sourceType !== "DOCUMENT" ? (
            <Button size="sm" variant="secondary" icon={<RefreshIcon />} loading={busy} onClick={retry}>
              Retry extraction
            </Button>
          ) : (
            <Button size="sm" variant="secondary" href="/">
              Upload a different file
            </Button>
          )
        }
      />
      {error && <ErrorState message={error.message} detail={error.detail} compact />}
    </div>
  );
}
