"use client";

export interface PromptExample {
  /** Short, recognisable label on the chip — not the prompt itself, which can be long. */
  label: string;
  /** Full prompt inserted into the field when clicked. */
  prompt: string;
}

/**
 * Clickable example prompts shown under a free-text prompt field. Unlike
 * CreateVideosForm's EXAMPLES (short fragments appended to an existing
 * document-based description), these are complete, ready-to-use prompts —
 * the field is the entire creative direction here, sent to the video model
 * as-is, so a beginner needs a full worked example to copy and edit, not a
 * modifier phrase. Clicking one replaces the field's current value.
 */
export function PromptExamples({ examples, onSelect }: { examples: PromptExample[]; onSelect: (prompt: string) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-medium text-faint">Not sure what to write? Try an example:</p>
      <div className="flex flex-wrap gap-1.5">
        {examples.map((ex) => (
          <button
            key={ex.label}
            type="button"
            title={ex.prompt}
            onClick={() => onSelect(ex.prompt)}
            className="rounded-lg border border-line bg-bg-elevated px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            {ex.label}
          </button>
        ))}
      </div>
    </div>
  );
}
