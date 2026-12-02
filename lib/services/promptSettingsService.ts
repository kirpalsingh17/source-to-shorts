/**
 * Admin/developer-editable prompt text (server-only).
 *
 * Only the STATIC instructional wording is editable here — never the dynamic
 * data blocks (source content, requirements, concept/plan JSON), which stay
 * code-generated in lib/ai/prompts.ts so the model always receives correct,
 * current data no matter what the instructions say.
 *
 * Overrides are stored in the ApplicationSetting key/value table under
 * "prompt:<key>" and fall back to the built-in default when unset.
 */

import "server-only";

import {
  CONTINUATION_INSTRUCTIONS_DEFAULT,
  DIRECTOR_ROLE_DEFAULT,
  SINGLE_VIDEO_INSTRUCTIONS_DEFAULT,
  VEO_SCENE_RULES_DEFAULT,
} from "@/lib/ai/prompts";
import type { PromptOverrides } from "@/lib/ai/types";
import { settingsRepository } from "@/lib/db/repositories/costs";
import { AppError } from "@/lib/domain/errors";

const KEY_PREFIX = "prompt:";

export interface PromptSlot {
  key: keyof PromptOverrides;
  label: string;
  description: string;
  default: string;
}

export const PROMPT_SLOTS: readonly PromptSlot[] = [
  {
    key: "directorRole",
    label: "Director role (system prompt)",
    description: "The model's persona and ground rules. Applied to every video-creation and extend call.",
    default: DIRECTOR_ROLE_DEFAULT,
  },
  {
    key: "singleVideoInstructions",
    label: "Single-video instructions",
    description: "The main instruction for the one-call flow: read the source, pick one concept, write the full plan.",
    default: SINGLE_VIDEO_INSTRUCTIONS_DEFAULT,
  },
  {
    key: "veoSceneRules",
    label: "Scene / video-model rules",
    description: "Rules for writing each scene's video-ready fields (visualPrompt, camera, lighting, continuity...). Shared by video creation and Extend.",
    default: VEO_SCENE_RULES_DEFAULT,
  },
  {
    key: "continuationInstructions",
    label: "Extend (continuation) instructions",
    description: "Instruction for writing the one new scene that continues an already-generated video.",
    default: CONTINUATION_INSTRUCTIONS_DEFAULT,
  },
];

function findSlot(key: string): PromptSlot {
  const slot = PROMPT_SLOTS.find((s) => s.key === key);
  if (!slot) throw new AppError(`"${key}" isn't an editable prompt.`, { category: "VALIDATION" });
  return slot;
}

export interface PromptSlotView extends PromptSlot {
  override: string | null;
  effective: string;
}

/** Every editable prompt slot, with its saved override (if any) and the text actually in effect. */
export async function listPromptSlots(): Promise<PromptSlotView[]> {
  const stored = await settingsRepository.all();
  return PROMPT_SLOTS.map((slot) => {
    const override = stored[`${KEY_PREFIX}${slot.key}`]?.trim() || null;
    return { ...slot, override, effective: override ?? slot.default };
  });
}

/** Overrides actually applied to prompts — empty values are treated as "not set". */
export async function getPromptOverrides(): Promise<PromptOverrides> {
  const stored = await settingsRepository.all();
  const overrides: PromptOverrides = {};
  for (const slot of PROMPT_SLOTS) {
    const value = stored[`${KEY_PREFIX}${slot.key}`]?.trim();
    if (value) overrides[slot.key] = value;
  }
  return overrides;
}

export async function setPromptOverride(key: string, value: string): Promise<void> {
  findSlot(key);
  const trimmed = value.trim();
  if (!trimmed) {
    await settingsRepository.delete(`${KEY_PREFIX}${key}`);
    return;
  }
  await settingsRepository.set(`${KEY_PREFIX}${key}`, trimmed);
}

export async function resetPromptOverride(key: string): Promise<void> {
  findSlot(key);
  await settingsRepository.delete(`${KEY_PREFIX}${key}`);
}
