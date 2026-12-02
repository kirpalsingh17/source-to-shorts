"use client";

import { useState, type ReactNode } from "react";

import { AlertIcon, ChevronDownIcon } from "./icons";

interface Props {
  title?: string;
  message: string;
  detail?: string | null;
  actions?: ReactNode;
  compact?: boolean;
}

/** Human-readable error with an expandable technical detail section. */
export function ErrorState({ title = "Something went wrong", message, detail, actions, compact }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div role="alert" className={`rounded-xl border border-[rgba(249,112,102,0.35)] bg-danger-soft ${compact ? "p-3" : "p-4"}`}>
      <div className="flex gap-3">
        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
        <div className="min-w-0 flex-1 space-y-1">
          {!compact && <p className="text-sm font-semibold text-ink">{title}</p>}
          <p className="text-sm leading-relaxed text-ink/90">{message}</p>
          {detail && (
            <div>
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="mt-1 inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
                aria-expanded={open}
              >
                Technical detail <ChevronDownIcon className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
              </button>
              {open && (
                <pre className="mono mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/30 p-2.5 text-[11px] leading-relaxed text-muted">
                  {detail}
                </pre>
              )}
            </div>
          )}
          {actions && <div className="flex flex-wrap gap-2 pt-2">{actions}</div>}
        </div>
      </div>
    </div>
  );
}

export function InlineNotice({ tone = "info", children }: { tone?: "info" | "warning" | "success"; children: ReactNode }) {
  const cls =
    tone === "warning"
      ? "border-[rgba(251,191,36,0.35)] bg-warning-soft text-warning"
      : tone === "success"
        ? "border-[rgba(52,211,153,0.35)] bg-success-soft text-success"
        : "border-[rgba(96,165,250,0.35)] bg-info-soft text-info";
  return <div className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${cls}`}>{children}</div>;
}
