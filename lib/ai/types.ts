/**
 * Provider interfaces. React components never see these — they talk to
 * /api routes, which call services, which call whichever provider is
 * configured. Swapping OpenAI for another LLM, or Veo for another video
 * model, means adding one implementation here.
 */

import type {
  CondensedChunk,
  ConceptListOutput,
  ContentAnalysisOutput,
  PlanScene,
  QuickConceptListOutput,
  SingleVideoPlanOutput,
  VideoPlanOutput,
} from "@/lib/validation/schemas";

/**
 * Admin/developer-editable prompt text (see lib/services/promptSettingsService.ts
 * and app/settings/prompts). Only the static instructional wording is
 * overridable — the dynamic data blocks always stay code-generated.
 */
export interface PromptOverrides {
  directorRole?: string;
  singleVideoInstructions?: string;
  continuationInstructions?: string;
  veoSceneRules?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

/** Every content-AI call reports what it used so costs can be recorded honestly. */
export interface AIResult<T> {
  data: T;
  provider: string;
  model: string;
  promptVersion: string;
  /** Null when the provider does not report usage (e.g. demo). */
  usage: TokenUsage | null;
  /** Characters of prompt actually sent — used for estimates and logs. */
  promptChars: number;
  /** Number of provider calls made (1 normally, 2 when a repair retry happened). */
  attempts: number;
}

export interface SourceForAI {
  title: string;
  sourceType: string;
  author: string | null;
  /** The representation to prompt with (raw text or condensed). */
  text: string;
  wasCondensed: boolean;
}

export interface ConceptForAI {
  title: string;
  description: string;
  videoAngle: string;
  whyThisWorks: string;
  keyTopics: string[];
  targetAudience: string;
  suggestedHook: string;
  suggestedFormat: string;
  estimatedDuration: number;
  additionalInstructions: string | null;
}

export interface VideoRequirements {
  targetDuration: number;
  sceneDurations: number[];
  aspectRatio: string;
  resolution: string;
  videoModel: string;
}

/** Target-platform tone/style guidance, resolved from lib/config/platforms.ts. Null = no specific platform. */
export interface PlatformGuidance {
  label: string;
  guidance: string;
}

export interface ContentAIProvider {
  readonly name: string;
  readonly model: string;
  condenseSource(input: { source: SourceForAI; text: string }): Promise<AIResult<CondensedChunk>>;
  analyzeContent(input: { source: SourceForAI }): Promise<AIResult<ContentAnalysisOutput>>;
  generateConcepts(input: { source: SourceForAI; analysis: ContentAnalysisOutput }): Promise<AIResult<ConceptListOutput>>;
  /** Simplified flow: exactly `count` (1-4) concepts guided by the user's free-text context. */
  generateQuickConcepts(input: {
    source: SourceForAI;
    analysis: ContentAnalysisOutput;
    context: string;
    count: number;
    platform: PlatformGuidance | null;
  }): Promise<AIResult<QuickConceptListOutput>>;
  /**
   * The plan already includes Veo-ready fields per scene (visualPrompt,
   * camera, lighting, environment, characters, continuity) — there is no
   * separate scene-plan call. Once a plan is CONFIRMED, generation makes no
   * further content-AI calls, only Veo calls.
   */
  generateVideoPlan(input: {
    source: SourceForAI;
    analysis: ContentAnalysisOutput | null;
    concept: ConceptForAI;
    userInstructions: string | null;
    requirements: VideoRequirements;
    platform: PlatformGuidance | null;
  }): Promise<AIResult<VideoPlanOutput>>;
  /**
   * Extend flow only: writes ONE additional scene that continues a completed
   * video, matching its existing styleBible/characters/continuity.
   */
  generateContinuationScene(input: {
    source: SourceForAI;
    plan: VideoPlanOutput;
    instructions: string | null;
    videoModel: string;
    aspectRatio: string;
    overrides?: PromptOverrides;
  }): Promise<AIResult<PlanScene>>;
  /**
   * The simplified single-video flow: ONE call replaces analyze -> concepts
   * -> plan for the common case of creating exactly one video. Returns a
   * trimmed analysis, the one concept the model chose, and the full
   * Veo-ready plan together (see SingleVideoPlanSchema).
   */
  generateSingleVideo(input: {
    source: SourceForAI;
    context: string;
    requirements: VideoRequirements;
    platform: PlatformGuidance | null;
    /** What kind of video this is (e.g. "Educational how-to / tutorial") and how it should be shot/produced (e.g. "Talking head") — set before the concept is invented, not just the construction requirements. */
    category: PlatformGuidance | null;
    style: PlatformGuidance | null;
    overrides?: PromptOverrides;
  }): Promise<AIResult<SingleVideoPlanOutput>>;
}

export interface TranscriptionResult {
  text: string;
  language: string | null;
  /** Audio duration in seconds when known (drives the cost record). */
  durationSeconds: number | null;
  provider: string;
  model: string;
}

export interface TranscriptionProvider {
  readonly name: string;
  readonly model: string;
  transcribe(input: { filePath: string; language?: string | null }): Promise<TranscriptionResult>;
}

export interface VideoClipRequest {
  prompt: string;
  durationSeconds: number;
  aspectRatio: string;
  resolution: string;
  videoModel: string;
  /**
   * Extend flow, Veo only: bytes of the clip this scene continues from. Veo's
   * extend mode takes bytes only (no mimeType — the SDK maps mimeType onto a
   * wire field the API rejects) and forces 8s/720p on models that support it.
   */
  sourceVideo?: { base64: string } | null;
  /**
   * Extend flow, Gemini Omni Flash only: the previous scene's own operation
   * id, sent as `previous_interaction_id` so the model continues its own
   * generation via multi-turn chaining — no file re-upload needed. (Omni
   * Flash's file-upload-then-reference path for extend currently hits a
   * backend bug — a malformed internal "blobstore://" URI on Google's side —
   * so this is the only extend path used for it; see omniFlashProvider.ts.)
   */
  previousOperationId?: string | null;
  /**
   * Image-to-video flow, Gemini Omni Flash only: 1-3 images sent inline
   * alongside the prompt, in order. One image is a starting/style frame;
   * two are read as first/last frame interpolation; more than one is also
   * how multi-subject reference works — which of these the model does is
   * inferred from the prompt wording, same as text/edit auto-detection.
   */
  referenceImages?: { base64: string; mimeType: string }[] | null;
  /**
   * Video-edit flow (uploaded video), Gemini Omni Flash only: the video to
   * edit, uploaded via the Files API and referenced by uri (Google's
   * documented pattern for editing a video the model didn't itself
   * generate — distinct from `previousOperationId`, which is for editing a
   * video Omni Flash already generated in a prior turn).
   */
  editSourceVideo?: { base64: string; mimeType: string } | null;
  /**
   * Explicit task hint for Gemini Omni Flash (e.g. "edit"). Most requests
   * leave this unset and let the model auto-detect from the input shape;
   * "edit" needs to be explicit since a previous_interaction_id alone is
   * ambiguous between continuing (extend) and revising (edit) the video.
   */
  task?: "edit" | "image_to_video" | null;
  /** Free-form metadata for logging only. */
  meta: { jobId: string; sceneId: string; sceneIndex: number };
}

export interface VideoOperationState {
  done: boolean;
  /** Present when done and successful; opaque handle passed back to download(). */
  video?: unknown;
  errorMessage?: string;
  errorDetail?: string;
  /**
   * The provider's real, durable operation id when it only became known at
   * completion (Omni Flash runs generation synchronously behind a local
   * handle - see omniFlashProvider.ts). generationService persists this over
   * the local handle so later chaining (extend / edit-existing) references
   * the real generation.
   */
  operationId?: string;
}

export interface VideoProvider {
  readonly name: string;
  /** Starts generation and returns a persistent operation id. */
  startClip(request: VideoClipRequest): Promise<{ operationId: string }>;
  /** Polls a previously started operation by its persisted id. */
  getOperation(operationId: string, request: VideoClipRequest): Promise<VideoOperationState>;
  /** Writes the finished clip to an absolute local path. */
  download(video: unknown, absoluteDestination: string, request: VideoClipRequest): Promise<void>;
}
