"use client";

import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { useId } from "react";

const control =
  "w-full rounded-xl border border-line bg-bg-elevated px-3.5 py-2.5 text-sm text-ink placeholder:text-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] disabled:opacity-60";

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
}

function Wrapper({ label, hint, error, className = "", id, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-[0.1em] text-muted">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-faint">{hint}</p> : null}
    </div>
  );
}

export function TextInput({ label, hint, error, className, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Wrapper label={label} hint={hint} error={error} className={className} id={id}>
      <input id={id} className={control} aria-invalid={Boolean(error) || undefined} {...rest} />
    </Wrapper>
  );
}

export function TextArea({ label, hint, error, className, rows = 4, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <Wrapper label={label} hint={hint} error={error} className={className} id={id}>
      <textarea id={id} rows={rows} className={`${control} resize-y leading-relaxed`} aria-invalid={Boolean(error) || undefined} {...rest} />
    </Wrapper>
  );
}

export function Select({ label, hint, error, className, children, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Wrapper label={label} hint={hint} error={error} className={className} id={id}>
      <select id={id} className={`${control} cursor-pointer`} {...rest}>
        {children}
      </select>
    </Wrapper>
  );
}

/** Pill-style single choice, e.g. duration / format. */
export function ChoiceGroup<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
  hint,
  className = "",
}: {
  label: string;
  value: T;
  options: { value: T; label: string; description?: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled || opt.disabled}
              title={opt.description}
              onClick={() => onChange(opt.value)}
              className={`rounded-lg border px-3 py-1.5 text-sm transition-colors disabled:opacity-40 ${
                active ? "border-accent bg-accent-soft text-accent-text" : "border-line bg-bg-elevated text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {hint && <p className="text-xs text-faint">{hint}</p>}
    </div>
  );
}
