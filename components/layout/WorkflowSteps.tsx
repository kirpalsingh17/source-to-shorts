import Link from "next/link";

import { CheckIcon } from "@/components/ui/icons";

export type StepKey = "create" | "plans" | "generate" | "results";

const STEPS: { key: StepKey; label: string }[] = [
  { key: "create", label: "Create" },
  { key: "plans", label: "Plans" },
  { key: "generate", label: "Generate" },
  { key: "results", label: "Results" },
];

/**
 * The step rail. `links` maps a step to a URL when navigation back to it is
 * meaningful; steps without a link are shown but not clickable.
 */
export function WorkflowSteps({ current, links = {} }: { current: StepKey; links?: Partial<Record<StepKey, string>> }) {
  const currentIndex = STEPS.findIndex((s) => s.key === current);
  return (
    <nav aria-label="Workflow" className="mb-8 overflow-x-auto">
      <ol className="flex min-w-max items-center gap-1 sm:gap-2">
        {STEPS.map((step, i) => {
          const state = i < currentIndex ? "done" : i === currentIndex ? "active" : "todo";
          const href = links[step.key];
          const inner = (
            <span
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                state === "active"
                  ? "border-accent bg-accent-soft text-accent-text"
                  : state === "done"
                    ? "border-line bg-bg-elevated text-muted hover:text-ink"
                    : "border-transparent text-faint"
              }`}
              aria-current={state === "active" ? "step" : undefined}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                  state === "done" ? "bg-success text-bg" : state === "active" ? "bg-accent text-accent-ink" : "bg-line text-faint"
                }`}
                aria-hidden
              >
                {state === "done" ? <CheckIcon className="h-3 w-3" /> : i + 1}
              </span>
              {step.label}
            </span>
          );
          return (
            <li key={step.key} className="flex items-center gap-1 sm:gap-2">
              {href && state !== "active" ? <Link href={href}>{inner}</Link> : inner}
              {i < STEPS.length - 1 && <span className={`h-px w-4 sm:w-8 ${i < currentIndex ? "bg-success/50" : "bg-line"}`} aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
