"use client";

import { CheckIcon, XIcon } from "@/components/ui/icons";
import type { StageStep } from "@/lib/domain/status";

/**
 * Real stage checklist — done / active / waiting / failed. Never a fake
 * percentage: the video model reports no progress figure.
 */
export function StageChecklist({ steps, compact }: { steps: StageStep[]; compact?: boolean }) {
  return (
    <ol className={compact ? "space-y-1.5" : "space-y-2.5"} aria-label="Generation progress">
      {steps.map((step) => (
        <li key={step.key} className="flex items-center gap-2.5 text-sm" aria-current={step.state === "active" ? "step" : undefined}>
          <span
            aria-hidden
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
              step.state === "done"
                ? "border-success bg-success text-bg"
                : step.state === "active"
                  ? "border-accent bg-accent-soft"
                  : step.state === "failed"
                    ? "border-danger bg-danger-soft text-danger"
                    : "border-line-strong"
            }`}
          >
            {step.state === "done" && <CheckIcon className="h-3 w-3" />}
            {step.state === "failed" && <XIcon className="h-3 w-3" />}
            {step.state === "active" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />}
          </span>
          <span className={step.state === "todo" ? "text-faint" : step.state === "active" ? "font-medium text-ink" : step.state === "failed" ? "text-danger" : "text-muted"}>
            {step.label}
          </span>
          <span className="sr-only">{step.state === "done" ? "complete" : step.state === "active" ? "in progress" : step.state === "failed" ? "failed" : "waiting"}</span>
        </li>
      ))}
    </ol>
  );
}
