import type { ReactNode } from "react";

import type { BatchStatus, JobStatus, SceneStatus, SourceStatus, StepState } from "@/lib/domain/status";
import { BATCH_STATUS_LABEL, JOB_STATUS_LABEL } from "@/lib/domain/status";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

const TONE: Record<Tone, string> = {
  neutral: "bg-bg-elevated text-muted border-line",
  accent: "bg-accent-soft text-accent-text border-[rgba(192,51,79,0.4)]",
  success: "bg-success-soft text-success border-[rgba(52,211,153,0.35)]",
  warning: "bg-warning-soft text-warning border-[rgba(251,191,36,0.35)]",
  danger: "bg-danger-soft text-danger border-[rgba(249,112,102,0.35)]",
  info: "bg-info-soft text-info border-[rgba(96,165,250,0.35)]",
};

export function Badge({ tone = "neutral", children, className = "", dot, pulse }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean; pulse?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${TONE[tone]} ${className}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full bg-current ${pulse ? "animate-pulse" : ""}`} aria-hidden />}
      {children}
    </span>
  );
}

export function jobTone(status: JobStatus): { tone: Tone; pulse: boolean } {
  switch (status) {
    case "COMPLETED":
      return { tone: "success", pulse: false };
    case "FAILED":
      return { tone: "danger", pulse: false };
    case "CANCELLED":
      return { tone: "neutral", pulse: false };
    case "PLAN_GENERATING":
    case "SCENE_PLANNING":
    case "GENERATING":
    case "ASSEMBLING":
      return { tone: "accent", pulse: true };
    case "CONFIRMED":
      return { tone: "info", pulse: false };
    case "PLAN_READY":
    case "PLAN_EDITED":
      return { tone: "warning", pulse: false };
    default:
      return { tone: "neutral", pulse: false };
  }
}

export function JobStatusPill({ status }: { status: JobStatus }) {
  const { tone, pulse } = jobTone(status);
  return (
    <Badge tone={tone} dot pulse={pulse}>
      {JOB_STATUS_LABEL[status]}
    </Badge>
  );
}

export function BatchStatusPill({ status }: { status: BatchStatus }) {
  const tone: Tone =
    status === "COMPLETED" ? "success" : status === "FAILED" ? "danger" : status === "PARTIAL_SUCCESS" ? "warning" : status === "GENERATING" || status === "PLANNING" ? "accent" : "neutral";
  return (
    <Badge tone={tone} dot pulse={status === "GENERATING" || status === "PLANNING"}>
      {BATCH_STATUS_LABEL[status]}
    </Badge>
  );
}

export function SourceStatusPill({ status }: { status: SourceStatus }) {
  const tone: Tone = status === "READY" ? "success" : status === "FAILED" ? "danger" : "accent";
  const label = status === "READY" ? "Content extracted" : status === "FAILED" ? "Extraction failed" : status === "EXTRACTING" ? "Extracting…" : "Uploading…";
  return (
    <Badge tone={tone} dot pulse={status === "EXTRACTING" || status === "UPLOADING"}>
      {label}
    </Badge>
  );
}

export function sceneTone(status: SceneStatus): Tone {
  return status === "COMPLETED" ? "success" : status === "FAILED" ? "danger" : status === "PENDING" ? "neutral" : "accent";
}

export function stepTone(state: StepState): Tone {
  return state === "done" ? "success" : state === "failed" ? "danger" : state === "active" ? "accent" : "neutral";
}
