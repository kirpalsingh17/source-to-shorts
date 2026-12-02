/**
 * Video category + style presets. Client-safe (no env access).
 *
 * Distinct from lib/config/platforms.ts (where the video is posted): these
 * describe what kind of video it is and how it's shot/produced, so the AI
 * knows what it's making before it invents a concept, tone or visual style.
 * A fixed, curated list rather than free text — most users can't articulate
 * "type of video" unprompted, but can recognise one from a short list.
 */

export interface VideoCategory {
  id: string;
  label: string;
  /** One example-anchored line shown in the picker's info tooltip — what it is, not just its name. */
  description: string;
}

export interface VideoStyle {
  id: string;
  label: string;
  /** Short production-style instruction sent to the AI, verbatim, and shown in the picker's info tooltip. */
  guidance: string;
}

export const VIDEO_CATEGORIES: readonly VideoCategory[] = [
  {
    id: "short_form_vertical",
    label: "Short-form vertical video",
    description: "A quick, punchy vertical clip built to stop the scroll — think TikTok or Reels, hook in the first second.",
  },
  {
    id: "how_to",
    label: "Educational how-to / tutorial",
    description: "Walks through steps to teach or explain something, e.g. \"how to fix a leaky faucet\" or \"3 tips for better sleep\".",
  },
  {
    id: "behind_the_scenes",
    label: "Behind the scenes",
    description: "A candid look at how something is made or how a team works, e.g. a factory floor tour or a day in the studio.",
  },
  {
    id: "product_demo",
    label: "Product demo / review",
    description: "Shows a product in use and explains its value, e.g. unboxing a gadget or walking through an app's features.",
  },
  {
    id: "ugc",
    label: "User-generated content (UGC)",
    description: "Looks like an everyday customer made it, not a brand — casual, authentic, testimonial-style.",
  },
  {
    id: "vlog",
    label: "Vlog",
    description: "A personal, narrated update from one person's perspective, e.g. \"a day in my life\" or a travel diary entry.",
  },
  {
    id: "comedy_skit",
    label: "Comedy / skit",
    description: "A short scripted scene built around a joke, gag or relatable bit rather than information or a pitch.",
  },
  {
    id: "live_stream",
    label: "Live stream",
    description: "Mimics the raw, in-the-moment feel of a live broadcast — less polished, more real-time energy.",
  },
] as const;

/**
 * Kept as one shared list rather than per-category, so it stays simple to
 * maintain — every style reads naturally against any category. Split into
 * category-specific lists later if a category needs options the others don't.
 */
export const VIDEO_STYLES: readonly VideoStyle[] = [
  {
    id: "talking_head",
    label: "Talking head",
    guidance: "A single presenter speaks directly to camera for most of the video; face/upper body fills the frame.",
  },
  {
    id: "cinematic_broll_vo",
    label: "Cinematic B-roll with voiceover",
    guidance: "Polished cinematic footage of the subject/scene carries the story, narrated by a voiceover — no on-camera presenter.",
  },
  {
    id: "lofi_selfie",
    label: "Lo-fi selfie, raw aesthetic",
    guidance: "Handheld, unpolished, phone-selfie framing and lighting — authentic and casual over polished production.",
  },
  {
    id: "text_overlay",
    label: "Text overlay / motion graphics",
    guidance: "Visuals are driven by on-screen text and graphic motion rather than a speaking presenter.",
  },
  {
    id: "interview",
    label: "Interview style",
    guidance: "Framed like a sit-down interview or conversation between two or more people.",
  },
  {
    id: "screen_recording",
    label: "Screen recording",
    guidance: "Footage is a screen capture (an app, piece of software or website) rather than a physical camera shot.",
  },
  {
    id: "animated",
    label: "Animated / illustrated",
    guidance: "Illustrated or animated visuals rather than live-action footage.",
  },
] as const;

export function getVideoCategory(id: string | null | undefined): VideoCategory | undefined {
  return VIDEO_CATEGORIES.find((c) => c.id === id);
}

export function getVideoStyle(id: string | null | undefined): VideoStyle | undefined {
  return VIDEO_STYLES.find((s) => s.id === id);
}

/** The subset of a category relevant to AI prompting — null when unset. */
export function categoryGuidanceFor(id: string | null | undefined): { label: string; guidance: string } | null {
  const category = getVideoCategory(id);
  return category ? { label: category.label, guidance: category.description } : null;
}

/** The subset of a style relevant to AI prompting — null when unset. */
export function styleGuidanceFor(id: string | null | undefined): { label: string; guidance: string } | null {
  const style = getVideoStyle(id);
  return style ? { label: style.label, guidance: style.guidance } : null;
}

/**
 * Turns a category + style into directive instructions, not just a fact
 * dump — synthesised into one brief, with an explicit anti-pattern reminder,
 * because a bare "category: X, style: Y" label pair still leaves the model
 * guessing at structure and reliably defaults to a talking-head video when
 * nothing tells it otherwise (the exact failure this was built to fix).
 * Shared by lib/ai/prompts.ts (OpenAI-facing) and videoContextPrefix below
 * (Gemini-facing) so both read the same synthesis, not two drifting copies.
 */
export function buildVideoContextLines(category: { label: string; guidance: string } | null, style: { label: string; guidance: string } | null): string[] {
  const lines: string[] = [];
  if (category) lines.push(`This is a ${category.label} video: ${category.guidance}`);
  if (style) {
    lines.push(`Shoot it as ${style.label}: ${style.guidance}`);
    if (style.label !== "Talking head") {
      lines.push("Do not default to a talking-head presenter video — follow the production style described above instead.");
    }
  } else if (category) {
    lines.push("Decide the most fitting production style yourself, consistent with this category.");
  }
  return lines;
}

/**
 * A short natural-language prefix for flows with no separate AI planning
 * step (direct prompt, image-to-video) — the category/style has nowhere
 * else to go but directly into the text sent to the video model. Null when
 * neither is set, so callers can skip adding it entirely.
 */
export function videoContextPrefix(categoryId: string | null | undefined, styleId: string | null | undefined): string | null {
  const lines = buildVideoContextLines(categoryGuidanceFor(categoryId), styleGuidanceFor(styleId));
  return lines.length ? lines.join(" ") : null;
}
