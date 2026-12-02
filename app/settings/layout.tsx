import type { ReactNode } from "react";

import { SettingsTabs } from "@/components/layout/SettingsTabs";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-text">Settings</p>
        <SettingsTabs />
      </div>
      {children}
    </div>
  );
}
