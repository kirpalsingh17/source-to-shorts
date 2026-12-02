"use client";

import { useState } from "react";

import { ChevronDownIcon, InfoIcon } from "@/components/ui/icons";
import { formatUsd } from "@/lib/pricing/pricing";

export interface CostLine {
  label: string;
  amountUsd: number;
  basis: string;
}

/**
 * Itemised cost lines with the formula behind each figure. Estimates are
 * labelled as estimates; recorded actuals as recorded. No figure is computed
 * here — everything comes from lib/pricing via the server.
 */
export function CostLines({ lines, title, actual, showTotal = true }: { lines: CostLine[]; title?: string; actual?: boolean; showTotal?: boolean }) {
  const [open, setOpen] = useState(false);
  const total = lines.reduce((s, l) => s + l.amountUsd, 0);
  return (
    <div className="rounded-xl border border-line bg-bg-elevated">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left"
      >
        <span className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">{title ?? (actual ? "Recorded cost" : "Estimated cost")}</span>
        <span className="flex items-center gap-2">
          {showTotal && <span className="mono text-sm font-semibold text-ink">{formatUsd(total, { approx: !actual })}</span>}
          <ChevronDownIcon className={`h-3.5 w-3.5 text-faint transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-line border-t border-line">
          {lines.map((line, i) => (
            <li key={i} className="px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-ink">{line.label}</span>
                <span className="mono text-muted">{formatUsd(line.amountUsd, { approx: !actual })}</span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-faint">{line.basis}</p>
            </li>
          ))}
          <li className="flex items-start gap-2 px-3.5 py-2.5 text-[11px] leading-snug text-faint">
            <InfoIcon className="mt-0.5 h-3 w-3 shrink-0" />
            {actual
              ? "Recorded from provider usage where reported; video generation amounts are duration-based because the video model reports no billing figure."
              : "Costs are estimates based on configured provider pricing and expected generation duration. Actual provider costs may vary."}
          </li>
        </ul>
      )}
    </div>
  );
}

export function CostPair({ estimated, actual, actualLabel = "Actual" }: { estimated: number | null; actual: number | null; actualLabel?: string }) {
  return (
    <dl className="grid grid-cols-2 gap-3">
      <div className="rounded-xl border border-line bg-bg-elevated px-3.5 py-2.5">
        <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Estimated</dt>
        <dd className="mono mt-0.5 text-lg font-semibold text-ink">{formatUsd(estimated, { approx: true })}</dd>
      </div>
      <div className="rounded-xl border border-line bg-bg-elevated px-3.5 py-2.5">
        <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{actualLabel}</dt>
        <dd className={`mono mt-0.5 text-lg font-semibold ${actual === null ? "text-faint" : "text-ink"}`}>{actual === null ? "unavailable" : formatUsd(actual)}</dd>
      </div>
    </dl>
  );
}
