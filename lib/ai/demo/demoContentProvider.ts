/**
 * DEMO implementation of ContentAIProvider. No network, no cost.
 *
 * Output is deterministic and derived from the actual source text (keywords,
 * sentences with numbers, etc.) so the UI can be exercised realistically.
 * It is labelled "demo" everywhere and is only active when AI_MODE=demo.
 */

import "server-only";

import { PROMPT_VERSIONS } from "../prompts";
import type { AIResult, ConceptForAI, ContentAIProvider, PlatformGuidance, SourceForAI, VideoRequirements } from "../types";
import type {
  CondensedChunk,
  ConceptListOutput,
  ContentAnalysisOutput,
  PlanScene,
  QuickConceptListOutput,
  SingleVideoPlanOutput,
  VideoPlanOutput,
} from "@/lib/validation/schemas";

export const DEMO_PROVIDER_NAME = "demo";
export const DEMO_MODEL = "demo-director-v1";

const STOPWORDS = new Set(
  "the a an and or but if then than so of to in on at by for with from as is are was were be been being it its this that these those we you they he she i our your their his her them us not no yes can could should would will may might do does did done have has had into over under about after before between during through out up down more most less least very just also only such any some all each other which who whom whose what when where why how there here own same too s t d ll re ve m".split(
    " ",
  ),
);

async function delay(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 30 && s.length < 260);
}

function keywords(text: string, count: number): string[] {
  const freq = new Map<string, number>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? []) {
    if (STOPWORDS.has(raw)) continue;
    freq.set(raw, (freq.get(raw) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, count)
    .map(([w]) => w);
}

/** Cuts at a word boundary so demo narration never ends mid-word. */
function trimToWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,;:\s]+$/, "") + ".";
}

function title(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function pick<T>(arr: T[], i: number, fallback: T): T {
  return arr.length ? arr[i % arr.length] : fallback;
}

function result<T>(data: T, promptVersion: string, promptChars: number): AIResult<T> {
  return { data, provider: DEMO_PROVIDER_NAME, model: DEMO_MODEL, promptVersion, usage: null, promptChars, attempts: 1 };
}

function buildAnalysis(source: SourceForAI): ContentAnalysisOutput {
  const sents = sentences(source.text);
  const kws = keywords(source.text, 8);
  const facts = sents.filter((s) => /\d/.test(s)).slice(0, 6);
  const topics = kws.slice(0, 5).map(title);
  return {
    summary: sents.slice(0, 3).join(" ") || `A demo analysis of "${source.title}".`,
    language: "en",
    contentType: source.sourceType === "YOUTUBE" ? "video transcript" : "article",
    majorTopics: topics.length ? topics : ["General"],
    importantFacts: facts.length ? facts : sents.slice(0, 3),
    recurringThemes: kws.slice(0, 4).map((k, i) => `${title(k)} and ${kws[(i + 1) % kws.length] ?? "impact"}`),
    interestingAngles: [
      `What ${kws[0] ?? "this"} changes for everyday people`,
      `The trade-offs behind ${kws[1] ?? "the main idea"}`,
      `A beginner's walkthrough of ${kws[2] ?? "the topic"}`,
    ],
    potentialHooks: [
      `Most people get ${kws[0] ?? "this"} wrong. Here's why.`,
      `${title(kws[1] ?? "This")} is changing faster than you think.`,
      `Three things about ${kws[2] ?? "this"} nobody tells you.`,
    ],
    audienceOpportunities: ["Curious general audience", "Professionals in the field", "Students and newcomers"],
    surprisingOrControversialPoints: sents.filter((s) => /but|however|surpris|contrar/i.test(s)).slice(0, 3),
    educationalOpportunities: [`Explain ${kws[0] ?? "the key idea"} in plain language`, `Show a step-by-step example`],
    storytellingOpportunities: [`Follow one person affected by ${kws[0] ?? "the topic"}`, `Before/after contrast`],
  };
}

const CONCEPT_TEMPLATES: {
  title: (t: string[]) => string;
  angle: string;
  format: string;
  audience: string;
  duration: number;
}[] = [
  { title: (t) => `Why ${title(t[0])} Is Changing Everything`, angle: "Big-picture explainer focused on impact and speed of change.", format: "explainer", audience: "Curious general audience", duration: 40 },
  { title: (t) => `3 ${title(t[1])} Mistakes To Avoid`, angle: "Practical listicle built from the pitfalls the source describes.", format: "listicle", audience: "Practitioners and professionals", duration: 30 },
  { title: (t) => `The Surprising Truth About ${title(t[2])}`, angle: "Myth-busting: lead with a common misconception, then correct it with source facts.", format: "myth-busting", audience: "Sceptics and newcomers", duration: 30 },
  { title: (t) => `${title(t[0])} In 40 Seconds`, angle: "Fast, dense summary of the core argument for people short on time.", format: "quick summary", audience: "Busy decision makers", duration: 40 },
  { title: (t) => `A Day With ${title(t[3])}`, angle: "Story-led: follow one person through a realistic scenario drawn from the source.", format: "story", audience: "Emotionally driven viewers", duration: 60 },
  { title: (t) => `What ${title(t[1])} Means For Beginners`, angle: "Plain-language educational walkthrough with one concrete example.", format: "tutorial", audience: "Students and beginners", duration: 40 },
  { title: (t) => `The Future Of ${title(t[4])}`, angle: "Forward-looking: extrapolate the trends the source describes.", format: "forecast", audience: "Industry watchers", duration: 30 },
  { title: (t) => `${title(t[2])} vs ${title(t[0])}: What Actually Matters`, angle: "Contrast two ideas from the source and resolve the tension.", format: "comparison", audience: "Analytical viewers", duration: 40 },
];

function buildConcepts(source: SourceForAI, analysis: ContentAnalysisOutput): ConceptListOutput {
  const kws = keywords(source.text, 10);
  while (kws.length < 5) kws.push(pick(["topic", "idea", "change", "future", "impact"], kws.length, "topic"));
  const sents = sentences(source.text);
  return {
    concepts: CONCEPT_TEMPLATES.map((tpl, i) => ({
      title: tpl.title(kws),
      shortDescription: `${tpl.angle} Built around: ${pick(sents, i, source.title)}`,
      videoAngle: tpl.angle,
      whyThisWorks: `Demo reasoning: the source mentions "${kws[i % kws.length]}" repeatedly and includes ${analysis.importantFacts.length} fact-like statements, e.g. "${pick(analysis.importantFacts, i, analysis.summary).slice(0, 120)}".`,
      keyTopics: [kws[i % kws.length], kws[(i + 1) % kws.length], kws[(i + 2) % kws.length]].map(title),
      targetAudience: tpl.audience,
      suggestedHook: pick(analysis.potentialHooks, i, `Here's what you need to know about ${kws[0]}.`),
      suggestedFormat: tpl.format,
      estimatedDurationSeconds: tpl.duration,
    })),
  };
}

/**
 * Exactly `count` concepts guided by the user's free-text context, for the
 * simplified upload+context flow. Keywords from the user's own words are
 * weighted first so the demo output visibly reacts to what they typed.
 */
function buildQuickConcepts(
  source: SourceForAI,
  analysis: ContentAnalysisOutput,
  context: string,
  count: number,
  platform: PlatformGuidance | null,
): QuickConceptListOutput {
  const contextKws = keywords(context, 6);
  const sourceKws = keywords(source.text, 10);
  const kws = [...contextKws, ...sourceKws.filter((k) => !contextKws.includes(k))];
  while (kws.length < 5) kws.push(pick(["topic", "idea", "change", "future", "impact"], kws.length, "topic"));
  const sents = sentences(source.text);
  const contextSummary = context.trim().length > 140 ? `${context.trim().slice(0, 140)}…` : context.trim();
  const platformNote = platform ? ` Shaped for ${platform.label}: ${platform.guidance.split(".")[0].toLowerCase()}.` : "";

  return {
    concepts: CONCEPT_TEMPLATES.slice(0, Math.max(1, Math.min(count, CONCEPT_TEMPLATES.length))).map((tpl, i) => ({
      title: tpl.title(kws),
      shortDescription: `${tpl.angle} Built around: ${pick(sents, i, source.title)}`,
      videoAngle: platform ? `${tpl.angle} Framed for ${platform.label}.` : tpl.angle,
      whyThisWorks:
        (contextSummary
          ? `Demo reasoning: follows your request ("${contextSummary}") and draws on "${kws[i % kws.length]}", which the source discusses with ${analysis.importantFacts.length} fact-like statements.`
          : `Demo reasoning: the source mentions "${kws[i % kws.length]}" repeatedly and includes ${analysis.importantFacts.length} fact-like statements.`) + platformNote,
      keyTopics: [kws[i % kws.length], kws[(i + 1) % kws.length], kws[(i + 2) % kws.length]].map(title),
      targetAudience: tpl.audience,
      suggestedHook: pick(analysis.potentialHooks, i, `Here's what you need to know about ${kws[0]}.`),
      suggestedFormat: tpl.format,
      estimatedDurationSeconds: tpl.duration,
    })),
  };
}

function buildPlan(
  source: SourceForAI,
  concept: ConceptForAI,
  userInstructions: string | null,
  requirements: VideoRequirements,
  platform: PlatformGuidance | null,
): VideoPlanOutput {
  const sents = sentences(source.text);
  const visualStyle = "cinematic documentary, warm palette, shallow depth of field";
  const characters = "one presenter, mid-30s, navy sweater, consistent across every scene";
  const environment = "bright modern studio with warm wood accents";
  const lighting = "warm key light, soft fill, gentle rim";
  const framing = requirements.aspectRatio === "9:16" ? "vertical 9:16 composition" : "widescreen 16:9 composition";
  const styleBible = `${visualStyle}. ${characters}. ${environment}, ${lighting}.`;

  const scenes: PlanScene[] = requirements.sceneDurations.map((duration, i) => {
    const n = i + 1;
    const isFirst = i === 0;
    const isLast = i === requirements.sceneDurations.length - 1;
    const narration = isFirst
      ? concept.suggestedHook
      : isLast
        ? `If this resonated, share it with someone who needs to hear it. ${title(concept.keyTopics[0] ?? "This")} matters.`
        : pick(sents, i * 3, `Point ${n} about ${concept.title}.`);
    const trimmedNarration = trimToWords(narration, Math.max(60, duration * 14));
    const visualDirection = isFirst
      ? `Close-up of a presenter in a bright modern studio, direct to camera, ${requirements.aspectRatio} framing, confident energy.`
      : isLast
        ? `Presenter smiles and gestures toward the viewer; soft warm light; the studio background gently blurs.`
        : `Cinematic b-roll illustrating ${concept.keyTopics[(i - 1) % concept.keyTopics.length] ?? "the topic"}: slow dolly move, shallow depth of field, consistent warm palette.`;
    return {
      id: `scene_${n}`,
      duration,
      title: isFirst ? "Hook" : isLast ? "Call to action" : `Point ${n - 1}: ${concept.keyTopics[(i - 1) % concept.keyTopics.length] ?? "Detail"}`,
      narration: trimmedNarration,
      visualDirection,
      onScreenText: null,
      transition: isLast ? "fade" : "cut",
      visualPrompt: `${visualDirection} ${styleBible} ${framing}. A narrator says: "${trimmedNarration}"`,
      camera: isFirst ? "medium close-up, slow push-in" : "slow dolly, 35mm, shallow depth of field",
      lighting,
      environment,
      characters,
      continuity: isFirst ? "Establishes presenter, wardrobe and studio for all following scenes." : `Same presenter, wardrobe, studio and colour grade as scene ${i}.`,
    };
  });
  return {
    title: concept.title,
    objective: `Help ${concept.targetAudience.toLowerCase()} understand ${concept.keyTopics.join(", ").toLowerCase()} in about ${requirements.targetDuration} seconds.`,
    targetAudience: concept.targetAudience,
    tone: platform
      ? `${platform.label.toLowerCase()}-native: ${platform.guidance.split(".")[0].toLowerCase()}`
      : userInstructions?.match(/dramatic/i)
        ? "dramatic, urgent"
        : userInstructions?.match(/simple|plain/i)
          ? "plain-spoken, friendly"
          : "confident, educational",
    visualStyle,
    hook: concept.suggestedHook,
    narrative:
      `${concept.videoAngle} Opens with the hook, develops ${Math.max(0, scenes.length - 2)} supporting points from the source, and closes with a clear call to action.` +
      (platform ? ` Written for ${platform.label}: ${platform.guidance}` : "") +
      (userInstructions ? ` User guidance applied: "${userInstructions}".` : ""),
    script: scenes.map((s) => s.narration).join(" "),
    cta: "Share this with someone who needs it.",
    visualDirection: "One presenter and warm, cinematic b-roll. Same studio, same wardrobe and same colour grade in every scene.",
    styleBible,
    scenes,
  };
}

export function createDemoContentProvider(): ContentAIProvider {
  return {
    name: DEMO_PROVIDER_NAME,
    model: DEMO_MODEL,

    async condenseSource({ source, text }): Promise<AIResult<CondensedChunk>> {
      await delay(300);
      const sents = sentences(text);
      return result(
        {
          summary: sents.slice(0, 2).join(" ") || source.title,
          keyPoints: sents.slice(2, 8),
          facts: sents.filter((s) => /\d/.test(s)).slice(0, 5),
          notableQuotes: sents.filter((s) => /"|“/.test(s)).slice(0, 3),
          entities: keywords(text, 6).map(title),
        },
        PROMPT_VERSIONS.condense,
        text.length,
      );
    },

    async analyzeContent({ source }) {
      await delay(1200);
      return result(buildAnalysis(source), PROMPT_VERSIONS.analysis, source.text.length);
    },

    async generateConcepts({ source, analysis }) {
      await delay(1500);
      return result(buildConcepts(source, analysis), PROMPT_VERSIONS.concepts, source.text.length);
    },

    async generateQuickConcepts({ source, analysis, context, count, platform }) {
      await delay(1500);
      return result(buildQuickConcepts(source, analysis, context, count, platform), PROMPT_VERSIONS.quickConcepts, source.text.length + context.length);
    },

    async generateVideoPlan({ source, concept, userInstructions, requirements, platform }): Promise<AIResult<VideoPlanOutput>> {
      await delay(1500);
      const plan = buildPlan(source, concept, userInstructions, requirements, platform);
      return result(plan, PROMPT_VERSIONS.videoPlan, source.text.length);
    },

    async generateSingleVideo({ source, context: rawContext, requirements, platform, category, style }): Promise<AIResult<SingleVideoPlanOutput>> {
      await delay(2200);
      const context = [category ? `Category: ${category.label}.` : null, style ? `Style: ${style.label}.` : null, rawContext].filter(Boolean).join(" ");
      const analysis = buildAnalysis(source);
      const chosen = buildQuickConcepts(source, analysis, context, 1, platform).concepts[0];
      const concept: ConceptForAI = {
        title: chosen.title,
        description: chosen.shortDescription,
        videoAngle: chosen.videoAngle,
        whyThisWorks: chosen.whyThisWorks,
        keyTopics: chosen.keyTopics,
        targetAudience: chosen.targetAudience,
        suggestedHook: chosen.suggestedHook,
        suggestedFormat: chosen.suggestedFormat,
        estimatedDuration: requirements.targetDuration,
        additionalInstructions: null,
      };
      const plan = buildPlan(source, concept, context, requirements, platform);
      const singleVideo: SingleVideoPlanOutput = {
        language: analysis.language,
        summary: analysis.summary,
        keyTopics: analysis.majorTopics,
        title: concept.title,
        description: concept.description,
        videoAngle: concept.videoAngle,
        whyThisWorks: concept.whyThisWorks,
        targetAudience: concept.targetAudience,
        suggestedHook: concept.suggestedHook,
        suggestedFormat: concept.suggestedFormat,
        objective: plan.objective,
        tone: plan.tone,
        visualStyle: plan.visualStyle,
        hook: plan.hook,
        narrative: plan.narrative,
        script: plan.script,
        cta: plan.cta,
        visualDirection: plan.visualDirection,
        styleBible: plan.styleBible,
        scenes: plan.scenes,
      };
      return result(singleVideo, PROMPT_VERSIONS.singleVideo, source.text.length + context.length);
    },

    async generateContinuationScene({ plan, instructions }): Promise<AIResult<PlanScene>> {
      await delay(900);
      const last = plan.scenes[plan.scenes.length - 1];
      const n = plan.scenes.length + 1;
      const narration = instructions?.trim()
        ? trimToWords(`Continuing on: ${instructions.trim()}`, 8 * 14)
        : trimToWords(`One more thing worth knowing: ${sentences(plan.script).slice(-1)[0] ?? plan.cta}`, 8 * 14);
      const scene: PlanScene = {
        id: `scene_${n}`,
        duration: 8,
        title: `Continuation ${n - 1}`,
        narration,
        visualDirection: `Same presenter and studio as the rest of this video, continuing directly from scene ${n - 1}.`,
        onScreenText: null,
        transition: "cut",
        visualPrompt: `${last.visualPrompt.split(".")[0]}. Continuing the shot directly from the previous scene, same presenter and studio. A narrator says: "${narration}"`,
        camera: last.camera,
        lighting: last.lighting,
        environment: last.environment,
        characters: last.characters,
        continuity: `Direct continuation of scene ${n - 1}: same presenter, wardrobe, studio and colour grade.`,
      };
      return result(scene, PROMPT_VERSIONS.continuationScene, JSON.stringify(plan).length);
    },
  };
}
