import { describe, expect, it } from "vitest";

import {
  DEFAULT_PRICING,
  actualLlmCost,
  estimateBatchCost,
  estimateConceptGenerationCost,
  estimateContentAnalysisCost,
  estimateScenePlanCost,
  estimateTokens,
  estimateTranscriptionCost,
  estimateVeoCost,
  estimateVideoJobCost,
  estimateVideoPlanCost,
  formatUsd,
  veoRatePerSecond,
} from "@/lib/pricing/pricing";

const cfg = DEFAULT_PRICING;

describe("Veo cost", () => {
  it("prices per generated second by model and resolution", () => {
    expect(veoRatePerSecond(cfg, "veo-3.1-generate-preview", "720p")).toBe(0.4);
    expect(veoRatePerSecond(cfg, "veo-3.1-fast-generate-preview", "1080p")).toBe(0.12);
    expect(veoRatePerSecond(cfg, "unknown-model", "720p")).toBeNull();
  });

  it("follows the documented example: 112 s × $0.40 = $44.80", () => {
    // Video A 5×8, Video B 5×8, Video C 4×8 = 112 s total
    const a = estimateVeoCost(cfg, "veo-3.1-generate-preview", "720p", [8, 8, 8, 8, 8]);
    const b = estimateVeoCost(cfg, "veo-3.1-generate-preview", "720p", [8, 8, 8, 8, 8]);
    const c = estimateVeoCost(cfg, "veo-3.1-generate-preview", "720p", [8, 8, 8, 8]);
    expect(a.amountUsd + b.amountUsd + c.amountUsd).toBeCloseTo(44.8, 2);
    expect(a.basis).toContain("40 s × $0.40/s");
  });

  it("explains itself when a combination is unpriced", () => {
    const e = estimateVeoCost(cfg, "nope", "720p", [8]);
    expect(e.amountUsd).toBe(0);
    expect(e.rate).toBeNull();
    expect(e.basis).toMatch(/No configured rate/);
  });
});

describe("LLM estimates", () => {
  it("estimates tokens at ~4 chars each", () => {
    expect(estimateTokens("abcd".repeat(100))).toBe(100);
    expect(estimateTokens(4001)).toBe(1001);
  });

  it("produces positive, formula-bearing estimates for every content operation", () => {
    for (const fn of [estimateContentAnalysisCost, estimateConceptGenerationCost, estimateVideoPlanCost, estimateScenePlanCost]) {
      const e = fn(cfg, 20_000);
      expect(e.amountUsd).toBeGreaterThan(0);
      expect(e.basis).toContain("gpt-5-mini");
      expect(e.basis).toMatch(/input tokens/);
    }
  });

  it("scales with source size", () => {
    expect(estimateContentAnalysisCost(cfg, 200_000).amountUsd).toBeGreaterThan(estimateContentAnalysisCost(cfg, 2_000).amountUsd);
  });

  it("prices real usage from reported tokens", () => {
    const actual = actualLlmCost(cfg, { inputTokens: 1_000_000, outputTokens: 1_000_000 }, "test");
    expect(actual.amountUsd).toBeCloseTo(0.25 + 2.0, 4);
    expect(actual.basis).toContain("reported by provider");
  });

  it("prices transcription per minute", () => {
    expect(estimateTranscriptionCost(cfg, 600).amountUsd).toBeCloseTo(0.03, 4);
  });
});

describe("per-job and additive batch cost", () => {
  const jobA = { videoModel: "veo-3.1-generate-preview", resolution: "720p", sceneDurations: [8, 8, 8, 8, 8], sourceChars: 10_000 };
  const jobB = { videoModel: "veo-3.1-fast-generate-preview", resolution: "720p", sceneDurations: [8, 8, 4], sourceChars: 10_000 };
  const jobC = { videoModel: "veo-3.1-lite-generate-preview", resolution: "1080p", sceneDurations: [8, 8, 8, 8], sourceChars: 10_000 };

  it("prices each job independently", () => {
    const a = estimateVideoJobCost(cfg, jobA);
    const b = estimateVideoJobCost(cfg, jobB);
    expect(a.veo.amountUsd).toBe(16);
    expect(b.veo.amountUsd).toBe(2);
    expect(a.assembly.amountUsd).toBe(0);
    expect(a.totalUsd).toBeCloseTo(a.veo.amountUsd + a.videoPlan.amountUsd + a.scenePlan.amountUsd, 2);
    expect(a.lines.map((l) => l.label)).toEqual(["Video generation", "Video planning", "Scene planning", "Video assembly"]);
  });

  it("uses recorded planning actuals instead of estimates when they exist", () => {
    const withActual = estimateVideoJobCost(cfg, { ...jobA, planningActualUsd: 0.01 });
    expect(withActual.totalUsd).toBeCloseTo(16.01, 2);
  });

  it("batch total is the sum of the independent job totals", () => {
    const batch = estimateBatchCost(cfg, [jobA, jobB, jobC]);
    const expected = batch.perJob.reduce((s, j) => s + j.totalUsd, 0);
    expect(batch.totalUsd).toBeCloseTo(expected, 2);
    expect(batch.totalScenes).toBe(12);
    expect(batch.totalVeoSeconds).toBe(40 + 20 + 32);
    expect(batch.perJob).toHaveLength(3);
  });

  it("formats currency honestly", () => {
    expect(formatUsd(1.6)).toBe("$1.60");
    expect(formatUsd(0.0034)).toBe("$0.0034");
    expect(formatUsd(null)).toBe("—");
    expect(formatUsd(2, { approx: true })).toBe("~$2.00");
  });
});
