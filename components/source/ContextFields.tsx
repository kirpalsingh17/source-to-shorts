"use client";

import { InfoTooltip } from "@/components/ui/Tooltip";
import { VIDEO_CATEGORIES, VIDEO_STYLES } from "@/lib/config/videoContext";

const NONE = "";

interface Props {
  category: string;
  onCategoryChange: (value: string) => void;
  style: string;
  onStyleChange: (value: string) => void;
}

/**
 * What kind of video this is and how it should be produced — asked BEFORE
 * the free-text description, so the AI writes a concept already knowing
 * "educational how-to, talking head" instead of guessing a tone from
 * nothing. A fixed curated list, not free text: most people can't describe
 * "type of video" unprompted but can recognise one from a short list — each
 * option carries a tap/hover info tooltip so an unfamiliar label (e.g.
 * "lo-fi selfie, raw aesthetic") is a one-tap lookup, not a guess.
 */
export function ContextFields({ category, onCategoryChange, style, onStyleChange }: Props) {
  return (
    <div className="card space-y-5 p-5 sm:p-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Context</p>
        <p className="mt-1 text-sm text-muted">Optional, but it makes a big difference — this tells the director what kind of video to plan for before it invents a concept.</p>
      </div>

      <OptionGroup
        label="Video category"
        value={category}
        onChange={onCategoryChange}
        options={VIDEO_CATEGORIES.map((c) => ({ value: c.id, label: c.label, description: c.description }))}
      />

      <OptionGroup
        label="Production style"
        value={style}
        onChange={onStyleChange}
        options={VIDEO_STYLES.map((s) => ({ value: s.id, label: s.label, description: s.guidance }))}
      />
    </div>
  );
}

function OptionGroup({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; description: string }[];
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        <button
          type="button"
          role="radio"
          aria-checked={value === NONE}
          onClick={() => onChange(NONE)}
          className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${
            value === NONE ? "border-accent bg-accent-soft text-accent-text" : "border-line bg-bg-elevated text-muted hover:border-line-strong hover:text-ink"
          }`}
        >
          Not specified
        </button>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <span
              key={opt.value}
              role="radio"
              aria-checked={active}
              tabIndex={0}
              onClick={() => onChange(opt.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onChange(opt.value);
                }
              }}
              className={`flex cursor-pointer items-center gap-1.5 rounded-lg border py-1.5 pl-3 pr-2 text-sm transition-colors ${
                active ? "border-accent bg-accent-soft text-accent-text" : "border-line bg-bg-elevated text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              {opt.label}
              <InfoTooltip text={opt.description} label={`What is "${opt.label}"?`} />
            </span>
          );
        })}
      </div>
    </div>
  );
}
