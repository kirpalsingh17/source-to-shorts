/**
 * Concept selection rules. Client-safe, pure.
 *
 * At most MAX_VIDEOS_PER_BATCH concepts may be selected. Attempting to select
 * one more is refused with a message — nothing is silently deselected.
 */

import { MAX_VIDEOS_PER_BATCH } from "@/lib/config/models";

export const MAX_SELECTED_CONCEPTS = MAX_VIDEOS_PER_BATCH;

export const SELECTION_LIMIT_MESSAGE = `You can create up to ${MAX_SELECTED_CONCEPTS} videos at a time.`;

export interface SelectionResult {
  selectedIds: string[];
  changed: boolean;
  /** Present when the request was refused. */
  message?: string;
}

/** Toggles a concept in the selection, enforcing the maximum. */
export function toggleConceptSelection(selectedIds: readonly string[], conceptId: string): SelectionResult {
  if (selectedIds.includes(conceptId)) {
    return { selectedIds: selectedIds.filter((id) => id !== conceptId), changed: true };
  }
  if (selectedIds.length >= MAX_SELECTED_CONCEPTS) {
    return { selectedIds: [...selectedIds], changed: false, message: SELECTION_LIMIT_MESSAGE };
  }
  return { selectedIds: [...selectedIds, conceptId], changed: true };
}

export function canSelectMore(selectedCount: number): boolean {
  return selectedCount < MAX_SELECTED_CONCEPTS;
}

export function selectionSummary(selectedCount: number): string {
  return `${selectedCount} of ${MAX_SELECTED_CONCEPTS} selected`;
}
