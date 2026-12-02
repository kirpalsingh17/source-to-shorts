"use client";

import { useEffect, useId, useRef, useState } from "react";

import { InfoIcon } from "@/components/ui/icons";

/**
 * A small "what does this mean?" affordance for option pickers where the
 * label alone isn't self-explanatory (e.g. "Lo-fi selfie, raw aesthetic").
 *
 * Deliberately click/tap-to-toggle rather than hover-only: hover tooltips
 * are invisible on touch devices, which is most of this app's traffic on a
 * form like this. Hover still opens/closes it too, as a bonus for desktop
 * mouse users, but nothing here is only reachable by hover.
 */
export function InfoTooltip({ text, label = "More info" }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:text-accent-text"
      >
        <InfoIcon className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className="absolute bottom-full left-1/2 z-20 mb-1.5 w-52 -translate-x-1/2 rounded-lg border border-line bg-bg-elevated p-2.5 text-left text-[11px] font-normal normal-case leading-snug text-muted shadow-lg"
        >
          {text}
        </span>
      )}
    </span>
  );
}
