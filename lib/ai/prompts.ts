/**
 * Versioned prompt templates for the "Video Director / Content Strategist".
 *
 * The LLM decides what each video is about (angle, hook, narrative, script,
 * scenes, visual direction). Veo only ever receives the per-scene visual
 * prompt produced here — never the original document.
 *
 * Prompt versions are stored on every generated row so future debugging can
 * tell which wording produced which output.
 */

import type { ConceptForAI, PlatformGuidance, PromptOverrides, SourceForAI, VideoRequirements } from "./types";
import { buildVideoContextLines } from "@/lib/config/videoContext";
import type { ContentAnalysisOutput, VideoPlanOutput } from "@/lib/validation/schemas";

export const PROMPT_VERSIONS = {
  condense: "condense-v1",
  analysis: "analysis-v1",
  concepts: "concepts-v1",
  quickConcepts: "quick-concepts-v1",
  videoPlan: "video-plan-v2",
  singleVideo: "single-video-v1",
  continuationScene: "continuation-scene-v1",
} as const;

/**
 * The admin/developer-editable slots (see app/settings/prompts and
 * lib/services/promptSettingsService.ts). Only the STATIC instructional text
 * is editable — the dynamic data blocks (source content, requirements,
 * concept/plan JSON) always stay code-generated so the model keeps receiving
 * correct, current data no matter what the instructions say.
 */
export const DIRECTOR_ROLE_DEFAULT =
  "You are a senior video director and content strategist. You turn written or spoken source material into short-form videos that are specific, accurate to the source, and never generic. You always answer with JSON that matches the provided schema exactly.";

export const SINGLE_VIDEO_INSTRUCTIONS_DEFAULT =
  `Read the source below and produce ONE short-form video from it in a single pass: ` +
  `first understand what the source is actually about (a brief summary, its language, its key topics), ` +
  `then decide the single best concept for a short video from it — grounded in the user's own description of what they want below — ` +
  `then write the complete ready-to-render plan for that one video: objective, target audience, tone, visual style, hook (first spoken line), ` +
  `narrative arc, full script, a CTA, overall visual direction, and the per-scene breakdown. ` +
  `Keep narration and visuals SEPARATE: narration is what is said, visualDirection is what is filmed. Ground every claim in the source — never invent facts.`;

export const CONTINUATION_INSTRUCTIONS_DEFAULT =
  `The video plan below has already been generated and confirmed. Write exactly ONE new scene that continues it — ` +
  `the next moment after the last scene, not a new video. It must read as part of the same continuous production.`;

export const VEO_SCENE_RULES_DEFAULT =
  `Each scene needs, alongside its narration and visualDirection, everything the video model (a text-to-video model that renders 4-8 second clips with native audio) needs to render it directly:\n` +
  `- visualPrompt: a SELF-CONTAINED prompt (the video model sees one scene at a time, nothing else) — subject, action, setting, camera, lighting, mood and style in 60-120 words. ` +
  `Include the exact spoken narration as dialogue when there is narration, e.g. a narrator or on-screen person says: "...".\n` +
  `- camera, lighting, environment, characters: concrete and specific, not generic.\n` +
  `- continuity: what must match the previous/next scene so the whole video looks like one continuous shoot.\n` +
  `- styleBible (top-level, once): the shared look — same characters, wardrobe, environment palette, lighting, visual style — applied consistently by every scene's continuity field.\n` +
  `No on-screen text overlays, no logos, no captions, no watermarks. Avoid brand names and real public figures.`;

const DIRECTOR_ROLE = DIRECTOR_ROLE_DEFAULT;

function sourceBlock(source: SourceForAI): string {
  const header = [
    `Title: ${source.title}`,
    `Source type: ${source.sourceType}`,
    source.author ? `Author/creator: ${source.author}` : null,
    source.wasCondensed
      ? "Note: the source was long, so this is a structured condensation of it. Treat every point as coming from the source."
      : null,
  ]
    .filter(Boolean)
    .join("\n");
  return `${header}\n\n----- SOURCE CONTENT -----\n${source.text}\n----- END OF SOURCE -----`;
}

export function buildCondensePrompt(input: { source: SourceForAI; text: string }) {
  return {
    system: DIRECTOR_ROLE,
    user:
      `This is a long source titled "${input.source.title}". ` +
      `Condense it faithfully: keep concrete facts, numbers, names, examples and memorable quotes. Do not add anything that is not in the text.\n\n` +
      `----- SOURCE CONTENT -----\n${input.text}\n----- END -----`,
  };
}

export function buildAnalysisPrompt(input: { source: SourceForAI }) {
  return {
    system: DIRECTOR_ROLE,
    user:
      `Analyse the following source to prepare for creating several DIFFERENT short videos from it. ` +
      `Identify major topics, important facts (with numbers where present), recurring themes, interesting angles, potential hooks, ` +
      `audience opportunities, surprising or controversial points, educational opportunities and storytelling opportunities. ` +
      `Be concrete and quote the source's own examples where possible. Set "language" to the ISO-639-1 code of the source text.\n\n` +
      sourceBlock(input.source),
  };
}

export function buildConceptsPrompt(input: { source: SourceForAI; analysis: ContentAnalysisOutput }) {
  return {
    system: DIRECTOR_ROLE,
    user:
      `Using the source and the analysis below, propose 6 to 10 short-form video concepts (20-60 seconds each). ` +
      `Every concept must be MEANINGFULLY different: a different angle, audience, format or emotional register — not variations of the same idea. ` +
      `Each concept becomes its own separate video. ` +
      `For "whyThisWorks", explain which parts of the source support the concept so the user understands why it was proposed. ` +
      `Hooks must be spoken-word openers (one sentence). Durations must be realistic for the amount of material.\n\n` +
      `----- ANALYSIS -----\n${JSON.stringify(input.analysis, null, 1)}\n----- END ANALYSIS -----\n\n` +
      sourceBlock(input.source),
  };
}

/**
 * A named platform's tone/style guidance, kept as its own clearly-labelled
 * prompt section — deliberately never merged into the user's own words, so
 * what the user typed and what the platform preset added stay distinguishable.
 */
function platformBlock(platform: PlatformGuidance | null): string | null {
  if (!platform) return null;
  return `----- TARGET PLATFORM -----\nThis video is being made for ${platform.label}. Write and shoot it in that platform's voice: ${platform.guidance}\n----- END TARGET PLATFORM -----`;
}

/**
 * What kind of video this is and how it should be shot/produced. Placed
 * before the user's request and the source material so it frames how both
 * are read, rather than being just another construction requirement — a
 * concept invented with no idea it's supposed to be a "talking head how-to"
 * vs a "cinematic product demo" is a guess, not a plan. The actual sentence
 * synthesis (directive instructions, not a bare fact list, plus the
 * talking-head anti-pattern reminder) lives in buildVideoContextLines so the
 * Gemini-facing direct-generation flows read the exact same wording.
 */
function videoContextBlock(category: PlatformGuidance | null, style: PlatformGuidance | null): string | null {
  const lines = buildVideoContextLines(category, style);
  if (!lines.length) return null;
  return `----- VIDEO CONTEXT -----\n${lines.join("\n")}\n----- END VIDEO CONTEXT -----`;
}

/**
 * The simplified "upload + context" flow: the user says how many videos they
 * want and describes them in one free-text box. No browse/pick step — the
 * model commits directly to that many concepts, guided by the user's words.
 */
export function buildQuickConceptsPrompt(input: {
  source: SourceForAI;
  analysis: ContentAnalysisOutput;
  context: string;
  count: number;
  platform: PlatformGuidance | null;
}) {
  const parts = [
    `The user wants exactly ${input.count} short-form video(s) made from the source below, described in their own words:\n\n` +
      `----- USER'S REQUEST (follow this closely) -----\n${input.context.trim()}\n----- END REQUEST -----`,
    `Produce exactly ${input.count} concept(s). If the user's request already names ${input.count} distinct topics/angles, map one concept to each; ` +
      `otherwise interpret their intent and, when more than one video is requested, make each concept meaningfully different (angle, audience or format) ` +
      `rather than near-duplicates. Ground every concept in the source and the analysis below. ` +
      `For "whyThisWorks", explain briefly how the concept satisfies the user's request and what in the source supports it.`,
  ];
  const platform = platformBlock(input.platform);
  if (platform) parts.push(platform);
  parts.push(`----- ANALYSIS -----\n${JSON.stringify(input.analysis, null, 1)}\n----- END ANALYSIS -----`);
  parts.push(sourceBlock(input.source));
  return { system: DIRECTOR_ROLE, user: parts.join("\n\n") };
}

function conceptBlock(concept: ConceptForAI): string {
  return [
    `Title: ${concept.title}`,
    `Description: ${concept.description}`,
    `Angle: ${concept.videoAngle}`,
    `Why this works: ${concept.whyThisWorks}`,
    `Key topics: ${concept.keyTopics.join(", ")}`,
    `Target audience: ${concept.targetAudience}`,
    `Suggested hook: ${concept.suggestedHook}`,
    `Suggested format: ${concept.suggestedFormat}`,
    concept.additionalInstructions ? `Notes added by the user while editing this concept: ${concept.additionalInstructions}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

function requirementsBlock(req: VideoRequirements): string {
  const scenes = req.sceneDurations.map((d, i) => `scene_${i + 1}: ${d} s`).join(", ");
  return [
    `Target length: about ${req.targetDuration} seconds.`,
    `Scene structure (fixed, use exactly these ${req.sceneDurations.length} scenes with these durations): ${scenes}.`,
    `Aspect ratio: ${req.aspectRatio} (${req.aspectRatio === "9:16" ? "vertical, mobile-first" : "horizontal"}).`,
    `Each scene will be generated as ONE AI video clip with native audio, then the clips are joined in order. Narration for a scene must fit its duration (about 2.3 words per second).`,
  ].join("\n");
}

/** Shared rules for writing a video-model-ready scene, reused by the plan, single-video and continuation prompts. */
const VEO_SCENE_RULES = VEO_SCENE_RULES_DEFAULT;

export function buildVideoPlanPrompt(input: {
  source: SourceForAI;
  analysis: ContentAnalysisOutput | null;
  concept: ConceptForAI;
  userInstructions: string | null;
  requirements: VideoRequirements;
  platform: PlatformGuidance | null;
}) {
  const parts = [
    `Create a detailed, ready-to-render plan for ONE short video based on the concept below. This video is independent of any other video; do not reference other concepts.`,
    `Deliver: objective, target audience, tone, visual style, hook (first spoken line), narrative arc, full script, a CTA, overall visual direction, and the per-scene breakdown. ` +
      `Keep narration and visuals SEPARATE: narration is what is said, visualDirection is what is filmed. Ground every claim in the source.`,
    VEO_SCENE_RULES,
    `----- REQUIREMENTS -----\n${requirementsBlock(input.requirements)}`,
    `----- CONCEPT -----\n${conceptBlock(input.concept)}`,
  ];
  const platform = platformBlock(input.platform);
  if (platform) parts.push(platform);
  if (input.userInstructions?.trim()) {
    parts.push(`----- ADDITIONAL INSTRUCTIONS FROM THE USER (follow them) -----\n${input.userInstructions.trim()}`);
  }
  if (input.analysis) {
    parts.push(`----- CONTENT ANALYSIS -----\n${JSON.stringify(input.analysis, null, 1)}`);
  }
  parts.push(sourceBlock(input.source));
  return { system: DIRECTOR_ROLE, user: parts.join("\n\n") };
}

/**
 * Extend flow: writes ONE new scene that continues an already-completed
 * video, matching its established styleBible/characters/continuity so it
 * reads as a seamless continuation rather than a new, unrelated clip.
 */
export function buildContinuationScenePrompt(input: {
  source: SourceForAI;
  plan: VideoPlanOutput;
  instructions: string | null;
  aspectRatio: string;
  duration: number;
  overrides?: PromptOverrides;
}) {
  const lastScene = input.plan.scenes[input.plan.scenes.length - 1];
  const parts = [
    `${input.overrides?.continuationInstructions?.trim() || CONTINUATION_INSTRUCTIONS_DEFAULT} (id "scene_${input.plan.scenes.length + 1}", duration ${input.duration} seconds).`,
    input.overrides?.veoSceneRules?.trim() || VEO_SCENE_RULES,
    `Match this video's existing styleBible exactly: ${input.plan.styleBible}`,
    `The scene immediately before this one — continue directly from it: ${JSON.stringify(lastScene, null, 1)}`,
    `Aspect ratio: ${input.aspectRatio}.`,
  ];
  if (input.instructions?.trim()) {
    parts.push(`----- WHAT THE USER WANTS ADDED (follow this) -----\n${input.instructions.trim()}`);
  } else {
    parts.push(`No specific direction was given — continue the existing narrative/script naturally toward its conclusion or a next logical beat.`);
  }
  parts.push(`----- FULL EXISTING PLAN (for context/continuity only — do not repeat these scenes) -----\n${JSON.stringify(input.plan, null, 1)}`);
  parts.push(sourceBlock(input.source));
  return { system: input.overrides?.directorRole?.trim() || DIRECTOR_ROLE, user: parts.join("\n\n") };
}

/**
 * Single-call flow: one OpenAI call replaces the old analyze -> concepts ->
 * plan sequence for the "create exactly one video" path. The model reads the
 * source once and returns a trimmed analysis, the one concept it chose, and
 * the full ready-to-render plan together (see SingleVideoPlanSchema).
 */
export function buildSingleVideoPrompt(input: {
  source: SourceForAI;
  context: string;
  requirements: VideoRequirements;
  platform: PlatformGuidance | null;
  category: PlatformGuidance | null;
  style: PlatformGuidance | null;
  overrides?: PromptOverrides;
}) {
  const parts = [input.overrides?.singleVideoInstructions?.trim() || SINGLE_VIDEO_INSTRUCTIONS_DEFAULT, input.overrides?.veoSceneRules?.trim() || VEO_SCENE_RULES];
  const videoContext = videoContextBlock(input.category, input.style);
  if (videoContext) parts.push(videoContext);
  parts.push(
    `----- WHAT THE USER WANTS (follow this closely) -----\n${input.context.trim()}\n----- END REQUEST -----`,
    `----- REQUIREMENTS -----\n${requirementsBlock(input.requirements)}`,
  );
  const platform = platformBlock(input.platform);
  if (platform) parts.push(platform);
  parts.push(sourceBlock(input.source));
  return { system: input.overrides?.directorRole?.trim() || DIRECTOR_ROLE, user: parts.join("\n\n") };
}
