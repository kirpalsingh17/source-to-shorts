"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import type { AiMode } from "@/lib/config/env";
import { FilmIcon, LayersIcon, PlusIcon, SettingsIcon } from "@/components/ui/icons";

const NAV = [
  { href: "/", label: "New source", icon: PlusIcon, match: (p: string) => p === "/" },
  { href: "/history", label: "History", icon: LayersIcon, match: (p: string) => p.startsWith("/history") },
  { href: "/settings/pricing", label: "Pricing & config", icon: SettingsIcon, match: (p: string) => p.startsWith("/settings") },
];

export function AppShell({ aiMode, children }: { aiMode: AiMode; children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-panel focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-[rgba(11,13,20,0.82)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 text-ink">
            <span className="btn-gradient flex h-8 w-8 items-center justify-center rounded-xl text-accent-ink shadow-[0_6px_18px_-8px_rgba(192,51,79,0.9)]">
              <FilmIcon className="h-4 w-4" />
            </span>
            <span className="text-base font-semibold tracking-tight">
              Source to Shorts <span className="hidden text-faint sm:inline">— one source, many videos</span>
            </span>
          </Link>

          <nav aria-label="Primary" className="flex items-center gap-1">
            {NAV.map((item) => {
              const active = item.match(pathname ?? "");
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${active ? "bg-accent-soft text-accent-text" : "text-muted hover:bg-panel-hover hover:text-ink"}`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
            <ModeBadge mode={aiMode} />
          </nav>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>

      <footer className="border-t border-line py-6 text-center text-xs text-faint">
        Localhost proof of concept · SQLite state · costs are estimates based on configured provider pricing
      </footer>
    </div>
  );
}

export function ModeBadge({ mode }: { mode: AiMode }) {
  const demo = mode === "demo";
  return (
    <span
      title={demo ? "AI_MODE=demo: no provider calls, placeholder content and clips" : "AI_MODE=real: OpenAI + Google video generation, paid API usage"}
      className={`ml-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wider ${
        demo ? "border-[rgba(251,191,36,0.45)] bg-warning-soft text-warning" : "border-[rgba(52,211,153,0.45)] bg-success-soft text-success"
      }`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {demo ? "DEMO MODE" : "REAL AI MODE"}
    </span>
  );
}
