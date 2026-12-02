import { describe, expect, it } from "vitest";

import { ASPECT_RATIOS, RESOLUTIONS } from "@/lib/config/models";
import { GENERAL_PLATFORM_ID, PLATFORM_PRESETS, getPlatformPreset, platformGuidanceFor, platformLabel } from "@/lib/config/platforms";

describe("platform presets", () => {
  it("includes the no-op 'general' preset with no AI guidance", () => {
    const general = getPlatformPreset(GENERAL_PLATFORM_ID);
    expect(general).not.toBeNull();
    expect(general!.guidance).toBe("");
  });

  it("every preset maps to a format Veo actually supports", () => {
    for (const preset of PLATFORM_PRESETS) {
      expect(ASPECT_RATIOS as readonly string[]).toContain(preset.aspectRatio);
      expect(RESOLUTIONS as readonly string[]).toContain(preset.resolution);
    }
  });

  it("every named platform (not 'general') has non-empty tone guidance", () => {
    for (const preset of PLATFORM_PRESETS) {
      if (preset.id === GENERAL_PLATFORM_ID) continue;
      expect(preset.guidance.length).toBeGreaterThan(10);
    }
  });

  it("has unique ids and includes the platforms asked for", () => {
    const ids = PLATFORM_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const expected of ["instagram_reels", "youtube_shorts", "youtube", "facebook", "twitter", "bluesky", "linkedin"]) {
      expect(ids).toContain(expected);
    }
  });

  it("platformGuidanceFor returns null for general/unset, and the label+guidance otherwise", () => {
    expect(platformGuidanceFor(null)).toBeNull();
    expect(platformGuidanceFor(undefined)).toBeNull();
    expect(platformGuidanceFor(GENERAL_PLATFORM_ID)).toBeNull();
    expect(platformGuidanceFor("unknown_platform")).toBeNull();

    const linkedin = platformGuidanceFor("linkedin");
    expect(linkedin).toEqual({ label: "LinkedIn", guidance: getPlatformPreset("linkedin")!.guidance });
  });

  it("platformLabel falls back to General for null/unknown ids", () => {
    expect(platformLabel(null)).toBe("General");
    expect(platformLabel("nope")).toBe("General");
    expect(platformLabel("linkedin")).toBe("LinkedIn");
  });
});
