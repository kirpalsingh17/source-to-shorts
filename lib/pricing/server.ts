/**
 * Server-side pricing configuration: DEFAULT_PRICING with environment
 * overrides applied. Pass the result to client components as a prop.
 *
 * Overrides (all optional, USD) - one per VIDEO_MODELS entry × resolution it
 * has a default rate for, keyed by its envKey (lib/config/models.ts):
 *   PRICE_VEO_OMNI_FLASH_360P, PRICE_VEO_OMNI_FLASH_720P, PRICE_VEO_OMNI_FLASH_1080P
 *   PRICE_LLM_INPUT_PER_1M,    PRICE_LLM_OUTPUT_PER_1M
 *   PRICE_TRANSCRIPTION_PER_MINUTE
 */

import "server-only";

import { getContentModel, getTranscriptionModel } from "@/lib/config/env";
import { getVideoModel } from "@/lib/config/models";
import { DEFAULT_PRICING, KNOWN_LLM_RATES, type PricingConfig } from "./pricing";

function num(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function getPricingConfig(): PricingConfig {
  const contentModel = getContentModel();
  const known = KNOWN_LLM_RATES[contentModel] ?? KNOWN_LLM_RATES["gpt-5-mini"];

  const veo: PricingConfig["veoUsdPerSecond"] = {};
  for (const [modelId, rates] of Object.entries(DEFAULT_PRICING.veoUsdPerSecond)) {
    const key = getVideoModel(modelId)?.envKey ?? modelId;
    veo[modelId] = Object.fromEntries(
      Object.entries(rates).map(([resolution, defaultRate]) => [
        resolution,
        num(`PRICE_VEO_${key}_${resolution.toUpperCase()}`) ?? defaultRate,
      ]),
    );
  }

  return {
    ...DEFAULT_PRICING,
    veoUsdPerSecond: veo,
    llm: {
      model: contentModel,
      usdPerMillionInputTokens: num("PRICE_LLM_INPUT_PER_1M") ?? known.usdPerMillionInputTokens,
      usdPerMillionOutputTokens: num("PRICE_LLM_OUTPUT_PER_1M") ?? known.usdPerMillionOutputTokens,
    },
    transcription: {
      model: getTranscriptionModel(),
      usdPerMinute: num("PRICE_TRANSCRIPTION_PER_MINUTE") ?? DEFAULT_PRICING.transcription.usdPerMinute,
    },
  };
}
