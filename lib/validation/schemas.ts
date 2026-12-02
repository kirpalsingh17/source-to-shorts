/**
 * Structured-output schemas for every important AI operation. Client-safe.
 *
 * These are used both to request structured JSON from the provider and to
 * validate what comes back. Fields are required-or-nullable (never optional)
 * because OpenAI strict mode demands every property be listed as required.
 */

import { z } from "zod";

// ---- Condensed representation of long sources --------------------------------

export const CondensedChunkSchema = z.object({
  summary: z.string(),
  keyPoints: z.array(z.string()),
  facts: z.array(z.string()),
  notableQuotes: z.array(z.string()),
  entities: z.array(z.string()),
});
export type CondensedChunk = z.infer<typeof CondensedChunkSchema>;

// ---- Content analysis --------------------------------------------------------------

export const ContentAnalysisSchema = z.object({
  summary: z.string().describe("3-5 sentence summary of the source"),
  language: z.string().describe("ISO-639-1 code of the source language, e.g. en"),
  contentType: z.string().describe("e.g. explainer article, interview transcript, research report"),
  majorTopics: z.array(z.string()).min(1),
  importantFacts: z.array(z.string()),
  recurringThemes: z.array(z.string()),
  interestingAngles: z.array(z.string()),
  potentialHooks: z.array(z.string()),
  audienceOpportunities: z.array(z.string()),
  surprisingOrControversialPoints: z.array(z.string()),
  educationalOpportunities: z.array(z.string()),
  storytellingOpportunities: z.array(z.string()),
});
export type ContentAnalysisOutput = z.infer<typeof ContentAnalysisSchema>;

// ---- Concepts -----------------------------------------------------------------------

export const ConceptSchema = z.object({
  title: z.string(),
  shortDescription: z.string(),
  videoAngle: z.string(),
  whyThisWorks: z.string().describe("Why the source supports this concept; cite what in the source it draws on"),
  keyTopics: z.array(z.string()).min(1),
  targetAudience: z.string(),
  suggestedHook: z.string(),
  suggestedFormat: z.string().describe("e.g. explainer, listicle, story, myth-busting, before/after"),
  estimatedDurationSeconds: z.number().int().min(15).max(90),
});
export type ConceptOutput = z.infer<typeof ConceptSchema>;

export const ConceptListSchema = z.object({
  concepts: z.array(ConceptSchema).min(4).max(10),
});
export type ConceptListOutput = z.infer<typeof ConceptListSchema>;

/**
 * Used by the simplified "upload + context" flow: the user says how many
 * videos they want (1-4) and describes them in free text; the model returns
 * exactly that many concepts guided by that text, skipping the browse/pick
 * step entirely.
 */
export const QuickConceptListSchema = z.object({
  concepts: z.array(ConceptSchema).min(1).max(4),
});
export type QuickConceptListOutput = z.infer<typeof QuickConceptListSchema>;

// ---- Video plan ---------------------------------------------------------------------
//
// One call produces BOTH the narrative plan AND the Veo-ready fields per scene
// (visualPrompt/camera/lighting/environment/characters/continuity). There is
// deliberately no separate "scene plan" step any more: by the time a plan is
// CONFIRMED, every scene already has everything Veo needs, so clicking
// "Confirm & Generate" makes zero further content-AI calls — only Veo calls.

export const PlanSceneSchema = z.object({
  id: z.string().describe("scene_1, scene_2, ..."),
  duration: z.number().int().describe("Seconds; must match the requested structure"),
  title: z.string(),
  narration: z.string().describe("Spoken words for this scene only"),
  visualDirection: z.string().describe("Human-readable summary of what the viewer sees, shown in the plan review UI"),
  onScreenText: z.string().nullable(),
  transition: z.string().describe("cut | dissolve | whip | fade"),
  // ---- Veo-ready fields (generated here, not in a separate later call) ----
  visualPrompt: z.string().describe("Self-contained Veo prompt for this exact clip: subject, action, setting, mood, style"),
  camera: z.string().describe("e.g. medium close-up, slow push-in, slow dolly"),
  lighting: z.string(),
  environment: z.string(),
  characters: z.string().describe("Who appears, consistent across every scene of this video"),
  continuity: z.string().describe("What must match the previous/next scene: wardrobe, palette, setting"),
});
export type PlanScene = z.infer<typeof PlanSceneSchema>;

export const VideoPlanSchema = z.object({
  title: z.string(),
  objective: z.string(),
  targetAudience: z.string(),
  tone: z.string(),
  visualStyle: z.string(),
  hook: z.string(),
  narrative: z.string().describe("Story arc in 2-4 sentences"),
  script: z.string().describe("Full narration in order"),
  cta: z.string(),
  visualDirection: z.string().describe("Overall look: palette, camera language, recurring subject"),
  styleBible: z.string().describe("The shared look applied to every scene: same characters, wardrobe, environment palette, lighting, visual style"),
  scenes: z.array(PlanSceneSchema).min(1).max(10),
});
export type VideoPlanOutput = z.infer<typeof VideoPlanSchema>;

/**
 * The single-call flow: one video, one OpenAI call. Merges what used to be
 * three separate calls (analyze source -> propose concepts -> write plan)
 * into one response — a trimmed analysis (just enough to ground the concept),
 * the concept itself, and the full Veo-ready plan, all in one shot.
 */
export const SingleVideoPlanSchema = z.object({
  language: z.string().describe("ISO-639-1 code of the source language, e.g. en"),
  summary: z.string().describe("3-5 sentence summary of the source"),
  keyTopics: z.array(z.string()).min(1),
  title: z.string(),
  description: z.string(),
  videoAngle: z.string(),
  whyThisWorks: z.string().describe("Why the source supports this angle; cite what in the source it draws on"),
  targetAudience: z.string(),
  suggestedHook: z.string(),
  suggestedFormat: z.string().describe("e.g. explainer, listicle, story, myth-busting, before/after"),
  objective: z.string(),
  tone: z.string(),
  visualStyle: z.string(),
  hook: z.string(),
  narrative: z.string().describe("Story arc in 2-4 sentences"),
  script: z.string().describe("Full narration in order"),
  cta: z.string(),
  visualDirection: z.string().describe("Overall look: palette, camera language, recurring subject"),
  styleBible: z.string().describe("The shared look applied to every scene: same characters, wardrobe, environment palette, lighting, visual style"),
  scenes: z.array(PlanSceneSchema).min(1).max(10),
});
export type SingleVideoPlanOutput = z.infer<typeof SingleVideoPlanSchema>;

// ---- Helpers -----------------------------------------------------------------------------

export interface ParseResult<T> {
  ok: true;
  data: T;
}
export interface ParseFailure {
  ok: false;
  issues: string[];
}

/** Parses raw text (or an object) against a schema and reports readable issues. */
export function parseStructured<T>(schema: z.ZodType<T>, raw: unknown): ParseResult<T> | ParseFailure {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(stripCodeFence(raw));
    } catch (error) {
      return { ok: false, issues: [`Response was not valid JSON: ${(error as Error).message}`] };
    }
  }
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  return {
    ok: false,
    issues: result.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
  };
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fence ? fence[1] : trimmed;
}
