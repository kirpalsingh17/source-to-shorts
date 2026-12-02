/**
 * OpenAI implementation of ContentAIProvider (server-only).
 *
 * Uses the Responses API with strict structured output (zod schema -> JSON
 * schema). Every response is validated again locally; an invalid response
 * triggers ONE repair retry that tells the model what was wrong, after which
 * the operation fails loudly. Usage tokens are returned for cost records.
 */

import "server-only";

import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";

import { getContentModel, getContentReasoningEffort, getOpenAiApiKey } from "@/lib/config/env";
import { AppError, sanitizeDetail } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";
import {
  CondensedChunkSchema,
  ConceptListSchema,
  ContentAnalysisSchema,
  PlanSceneSchema,
  QuickConceptListSchema,
  SingleVideoPlanSchema,
  VideoPlanSchema,
  parseStructured,
} from "@/lib/validation/schemas";
import {
  PROMPT_VERSIONS,
  buildAnalysisPrompt,
  buildConceptsPrompt,
  buildCondensePrompt,
  buildContinuationScenePrompt,
  buildQuickConceptsPrompt,
  buildSingleVideoPrompt,
  buildVideoPlanPrompt,
} from "../prompts";
import type { AIResult, ContentAIProvider } from "../types";

const PROVIDER_NAME = "openai";

function getClient(): OpenAI {
  const apiKey = getOpenAiApiKey();
  if (!apiKey) {
    throw new AppError(
      "The content AI service isn't configured. Add OPENAI_API_KEY to .env.local and restart the dev server (or set AI_MODE=demo).",
      { category: "CONFIGURATION" },
    );
  }
  return new OpenAI({ apiKey, timeout: 180_000, maxRetries: 1 });
}

function supportsReasoning(model: string): boolean {
  return /^(gpt-5|o[1-9])/i.test(model);
}

interface Prompt {
  system: string;
  user: string;
}

async function callStructured<T>(
  schema: z.ZodType<T>,
  schemaName: string,
  prompt: Prompt,
  promptVersion: string,
  logContext: Record<string, unknown>,
): Promise<AIResult<T>> {
  const client = getClient();
  const model = getContentModel();
  const format = zodTextFormat(schema, schemaName);
  const promptChars = prompt.system.length + prompt.user.length;

  let usageIn = 0;
  let usageOut = 0;
  let attempts = 0;
  let lastIssues: string[] = [];

  const messages: OpenAI.Responses.ResponseInputItem[] = [
    { role: "system", content: prompt.system },
    { role: "user", content: prompt.user },
  ];

  for (let attempt = 1; attempt <= 2; attempt++) {
    attempts = attempt;
    const started = Date.now();
    let response: OpenAI.Responses.Response;
    try {
      response = await client.responses.create({
        model,
        input: messages,
        text: { format },
        ...(supportsReasoning(model) ? { reasoning: { effort: getContentReasoningEffort() } } : {}),
      });
    } catch (error) {
      throw mapOpenAiError(error);
    }

    usageIn += response.usage?.input_tokens ?? 0;
    usageOut += response.usage?.output_tokens ?? 0;

    const text = response.output_text ?? "";
    const refusal = findRefusal(response);
    logger.info("openai.structured", {
      ...logContext,
      model,
      schema: schemaName,
      attempt,
      ms: Date.now() - started,
      inputTokens: response.usage?.input_tokens,
      outputTokens: response.usage?.output_tokens,
      status: response.status,
    });

    if (refusal) {
      throw new AppError(`The AI declined this request: ${refusal}`, {
        category: "AI_OUTPUT",
        technicalDetail: `Refusal on ${schemaName}`,
        retryable: false,
      });
    }

    const parsed = parseStructured(schema, text);
    if (parsed.ok) {
      return {
        data: parsed.data,
        provider: PROVIDER_NAME,
        model,
        promptVersion,
        usage: { inputTokens: usageIn, outputTokens: usageOut, totalTokens: usageIn + usageOut },
        promptChars,
        attempts,
      };
    }

    lastIssues = parsed.issues;
    logger.warn("openai.structured.invalid", { ...logContext, schema: schemaName, attempt, issues: parsed.issues });

    // Repair pass: keep the conversation, add the model's own answer and the problems.
    messages.push({ role: "assistant", content: text.slice(0, 20_000) });
    messages.push({
      role: "user",
      content:
        `Your previous JSON did not satisfy the schema. Problems:\n- ${parsed.issues.join("\n- ")}\n` +
        `Return the corrected JSON only.`,
    });
  }

  throw new AppError("The AI returned a response that didn't match the expected structure, even after a retry.", {
    category: "AI_OUTPUT",
    technicalDetail: lastIssues.join("; "),
    retryable: true,
  });
}

function findRefusal(response: OpenAI.Responses.Response): string | null {
  for (const item of response.output ?? []) {
    if (item.type === "message") {
      for (const part of item.content) {
        if (part.type === "refusal") return part.refusal;
      }
    }
  }
  return null;
}

export function mapOpenAiError(error: unknown): AppError {
  const status = (error as { status?: number })?.status;
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  const detail = sanitizeDetail(raw);

  if (status === 401 || lower.includes("incorrect api key") || lower.includes("invalid_api_key")) {
    return new AppError("OpenAI rejected the configured API key. Check OPENAI_API_KEY in .env.local.", {
      category: "CONFIGURATION",
      technicalDetail: detail,
      cause: error,
    });
  }
  if (status === 429 || lower.includes("rate limit") || lower.includes("quota")) {
    return new AppError("OpenAI is rate limiting or out of quota right now. Wait a moment and retry.", {
      category: "RATE_LIMIT",
      technicalDetail: detail,
      cause: error,
    });
  }
  if (status === 404 || lower.includes("does not exist") || lower.includes("model_not_found")) {
    return new AppError(`The configured content model isn't available to this account (${getContentModel()}). Change CONTENT_AI_MODEL.`, {
      category: "CONFIGURATION",
      technicalDetail: detail,
      cause: error,
    });
  }
  if (status === 400) {
    return new AppError("OpenAI rejected the request. The technical detail explains what it objected to.", {
      category: "PROVIDER",
      technicalDetail: detail,
      cause: error,
    });
  }
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("econnreset")) {
    return new AppError("The content AI request timed out. Please retry.", {
      category: "TIMEOUT",
      technicalDetail: detail,
      cause: error,
    });
  }
  return new AppError("The content AI request failed. Please retry.", {
    category: "PROVIDER",
    technicalDetail: detail,
    cause: error,
  });
}

export function createOpenAiContentProvider(): ContentAIProvider {
  const model = getContentModel();
  return {
    name: PROVIDER_NAME,
    model,
    condenseSource: (input) =>
      callStructured(CondensedChunkSchema, "condensed_chunk", buildCondensePrompt(input), PROMPT_VERSIONS.condense, {
        op: "condense",
        chars: input.text.length,
      }),
    analyzeContent: (input) =>
      callStructured(ContentAnalysisSchema, "content_analysis", buildAnalysisPrompt(input), PROMPT_VERSIONS.analysis, {
        op: "analysis",
      }),
    generateConcepts: (input) =>
      callStructured(ConceptListSchema, "concept_list", buildConceptsPrompt(input), PROMPT_VERSIONS.concepts, {
        op: "concepts",
      }),
    generateQuickConcepts: (input) =>
      callStructured(QuickConceptListSchema, "quick_concept_list", buildQuickConceptsPrompt(input), PROMPT_VERSIONS.quickConcepts, {
        op: "quickConcepts",
        count: input.count,
        platform: input.platform?.label,
      }),
    generateVideoPlan: (input) =>
      callStructured(VideoPlanSchema, "video_plan", buildVideoPlanPrompt(input), PROMPT_VERSIONS.videoPlan, {
        op: "videoPlan",
        concept: input.concept.title,
        platform: input.platform?.label,
      }),
    generateContinuationScene: (input) =>
      callStructured(
        PlanSceneSchema,
        "continuation_scene",
        buildContinuationScenePrompt({
          source: input.source,
          plan: input.plan,
          instructions: input.instructions,
          aspectRatio: input.aspectRatio,
          duration: 8,
          overrides: input.overrides,
        }),
        PROMPT_VERSIONS.continuationScene,
        { op: "continuationScene", title: input.plan.title },
      ),
    generateSingleVideo: (input) =>
      callStructured(
        SingleVideoPlanSchema,
        "single_video_plan",
        buildSingleVideoPrompt({
          source: input.source,
          context: input.context,
          requirements: input.requirements,
          platform: input.platform,
          category: input.category,
          style: input.style,
          overrides: input.overrides,
        }),
        PROMPT_VERSIONS.singleVideo,
        { op: "singleVideo", platform: input.platform?.label, category: input.category?.label, style: input.style?.label },
      ),
  };
}
