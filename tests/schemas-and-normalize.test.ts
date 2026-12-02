import { describe, expect, it } from "vitest";

import { cleanText, countWords, normalizeContent, stripMarkdown } from "@/lib/extraction/normalize";
import { ConceptListSchema, VideoPlanSchema, parseStructured } from "@/lib/validation/schemas";

describe("structured AI output validation", () => {
  const validPlan = {
    title: "T",
    objective: "O",
    targetAudience: "A",
    tone: "calm",
    visualStyle: "cinematic",
    hook: "H",
    narrative: "N",
    script: "S",
    cta: "C",
    visualDirection: "V",
    styleBible: "B",
    scenes: [
      {
        id: "scene_1",
        duration: 8,
        title: "s",
        narration: "n",
        visualDirection: "v",
        onScreenText: null,
        transition: "cut",
        visualPrompt: "p".repeat(30),
        camera: "c",
        lighting: "l",
        environment: "e",
        characters: "ch",
        continuity: "co",
      },
    ],
  };

  it("accepts a valid plan, including JSON wrapped in a code fence", () => {
    const fenced = "```json\n" + JSON.stringify(validPlan) + "\n```";
    const r = parseStructured(VideoPlanSchema, fenced);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.scenes[0].duration).toBe(8);
  });

  it("rejects an invalid plan with readable issues (the repair path input)", () => {
    const r = parseStructured(VideoPlanSchema, { ...validPlan, scenes: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]).toMatch(/^scenes:/);
  });

  it("rejects non-JSON text", () => {
    const r = parseStructured(VideoPlanSchema, "Sure! Here is your plan: ...");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]).toMatch(/not valid JSON/);
  });

  it("requires 4-10 concepts with the documented fields", () => {
    const concept = {
      title: "t",
      shortDescription: "d",
      videoAngle: "a",
      whyThisWorks: "w",
      keyTopics: ["k"],
      targetAudience: "x",
      suggestedHook: "h",
      suggestedFormat: "explainer",
      estimatedDurationSeconds: 40,
    };
    expect(parseStructured(ConceptListSchema, { concepts: [concept, concept, concept, concept] }).ok).toBe(true);
    expect(parseStructured(ConceptListSchema, { concepts: [concept] }).ok).toBe(false);
    expect(parseStructured(ConceptListSchema, { concepts: [{ ...concept, estimatedDurationSeconds: 5 }, concept, concept, concept] }).ok).toBe(false);
  });

  it("requires every Veo-ready field on each scene (no separate scene-plan call any more)", () => {
    const { visualPrompt: _drop, ...sceneMissingPrompt } = validPlan.scenes[0];
    expect(parseStructured(VideoPlanSchema, { ...validPlan, scenes: [sceneMissingPrompt] }).ok).toBe(false);
  });
});

describe("source normalisation", () => {
  it("normalises a document into the common shape", () => {
    const n = normalizeContent({
      sourceType: "DOCUMENT",
      sourceName: "report.pdf",
      originalFileName: "report.pdf",
      title: null,
      text: "  How to Start a Community Garden  \r\n\r\n\r\nVolunteers prepare the garden beds.   It's a team effort.\n",
      extractionMethod: "pdf-parse",
    });
    expect(n.sourceType).toBe("DOCUMENT");
    expect(n.title).toBe("How to Start a Community Garden");
    expect(n.extractedText).toBe("How to Start a Community Garden\n\nVolunteers prepare the garden beds. It's a team effort.");
    expect(n.wordCount).toBe(15);
    expect(n.characterCount).toBe(n.extractedText.length);
    expect(n.sourceUrl).toBeNull();
    expect(n.extractionMethod).toBe("pdf-parse");
  });

  it("normalises a WordPress article and a YouTube transcript the same way", () => {
    const wp = normalizeContent({ sourceType: "WORDPRESS", sourceName: "x", sourceUrl: "https://example.com/a", title: "Post", author: "Jo", text: "Body text here.", extractionMethod: "wp-rest-api" });
    const yt = normalizeContent({ sourceType: "YOUTUBE", sourceName: "y", sourceUrl: "https://youtube.com/watch?v=abc", title: "Vid", author: "Ch", text: "spoken words", language: "EN", extractionMethod: "youtube-captions" });
    for (const n of [wp, yt]) {
      expect(typeof n.extractedText).toBe("string");
      expect(n.wordCount).toBeGreaterThan(0);
      expect(n.author).toBeTruthy();
    }
    expect(yt.language).toBe("en");
    expect(wp.title).toBe("Post");
  });

  it("falls back to the file name for a title when the text has no usable line", () => {
    const n = normalizeContent({ sourceType: "DOCUMENT", sourceName: "notes.txt", originalFileName: "notes.txt", text: "ok", extractionMethod: "plain-text" });
    expect(n.title).toBe("notes");
  });

  it("cleans whitespace, counts words, strips markdown", () => {
    expect(cleanText("a \t b\n\n\n\nc")).toBe("a b\n\nc");
    expect(countWords("Hello, world! It's 2026.")).toBe(4);
    expect(stripMarkdown("# Title\n\n**bold** and [link](http://x)\n- item")).toContain("Title");
    expect(stripMarkdown("**bold** and [link](http://x)")).toBe("bold and link");
  });
});
