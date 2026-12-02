"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { TextArea } from "@/components/ui/Field";
import { RefreshIcon } from "@/components/ui/icons";
import { del, describeError, patch } from "@/lib/client/api";
import type { PromptSlotView } from "@/lib/services/promptSettingsService";

export function PromptEditor({ initialSlots }: { initialSlots: PromptSlotView[] }) {
  const [slots, setSlots] = useState(initialSlots);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.fromEntries(initialSlots.map((s) => [s.key, s.effective])));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);

  async function save(key: string) {
    setBusy(key);
    setError(null);
    try {
      const updated = await patch<PromptSlotView[]>(`/api/settings/prompts/${key}`, { value: drafts[key] });
      setSlots(updated);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function reset(key: string) {
    setBusy(key);
    setError(null);
    try {
      const updated = await del<PromptSlotView[]>(`/api/settings/prompts/${key}`);
      setSlots(updated);
      const found = updated.find((s) => s.key === key);
      if (found) setDrafts((d) => ({ ...d, [key]: found.effective }));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error.message} detail={error.detail} />}
      {slots.map((slot) => {
        const dirty = drafts[slot.key] !== slot.effective;
        return (
          <Card key={slot.key}>
            <div className="mb-3 flex items-center justify-between gap-2">
              {slot.override ? <Badge tone="accent">Customized</Badge> : <Badge tone="neutral">Using default</Badge>}
            </div>
            <TextArea label={slot.label} hint={slot.description} rows={6} value={drafts[slot.key] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [slot.key]: e.target.value }))} />
            <div className="mt-3 flex justify-end gap-2">
              {slot.override && (
                <Button size="sm" variant="ghost" icon={<RefreshIcon />} loading={busy === slot.key} onClick={() => reset(slot.key)}>
                  Reset to default
                </Button>
              )}
              <Button size="sm" variant="primary" disabled={!dirty} loading={busy === slot.key} onClick={() => save(slot.key)}>
                Save
              </Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
