"use client";

import { useEffect, useRef } from "react";

import type { BatchDto } from "@/lib/domain/dto";

const POLL_INTERVAL_MS = 4000;

/**
 * Polls GET /api/batches/{id} while `active` is true. Each poll advances every
 * in-flight job on the server (Veo operation checks, downloads, assembly) and
 * returns the persisted state, so a refreshed tab picks up exactly where the
 * previous one left off.
 *
 * Guarantees: one loop per batch id, no overlapping requests, cleanup on
 * unmount, results from a superseded id are discarded.
 */
export function useBatchPolling({ batchId, active, onUpdate }: { batchId: string; active: boolean; onUpdate: (batch: BatchDto) => void }) {
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const tick = async () => {
      if (cancelled) return;
      try {
        const response = await fetch(`/api/batches/${batchId}`, { signal: controller.signal, cache: "no-store" });
        if (cancelled) return;
        if (response.ok) {
          const batch = (await response.json()) as BatchDto;
          if (!cancelled) onUpdateRef.current(batch);
        }
      } catch (error) {
        if (cancelled || (error as Error)?.name === "AbortError") return;
        // Network hiccup: keep polling.
      }
      if (!cancelled) timer = setTimeout(tick, POLL_INTERVAL_MS);
    };

    timer = setTimeout(tick, 1500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      controller.abort();
    };
  }, [batchId, active]);
}
