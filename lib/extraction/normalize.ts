/**
 * Normalises any extracted content into the common ContentDocument shape.
 * Client-safe, pure — covered by tests/normalize.test.ts.
 *
 * Concept generation never cares whether the text came from a PDF, a
 * WordPress post or a YouTube transcript.
 */

/**
 * TEXT, IMAGE and VIDEO_EDIT are synthetic - lib/services/directGenerationService.ts
 * creates a minimal SourceDocument of one of these types for the direct
 * text-prompt, image-to-video and video-edit flows, which skip document
 * extraction and the whole analyze/concept/plan pipeline entirely (there's
 * no document).
 */
export type SourceType = "DOCUMENT" | "WORDPRESS" | "YOUTUBE" | "TEXT" | "IMAGE" | "VIDEO_EDIT";

export interface RawExtraction {
  sourceType: SourceType;
  sourceName: string;
  sourceUrl?: string | null;
  originalFileName?: string | null;
  title?: string | null;
  author?: string | null;
  text: string;
  language?: string | null;
  extractionMethod: string;
}

export interface NormalizedContent {
  sourceType: SourceType;
  sourceName: string;
  sourceUrl: string | null;
  originalFileName: string | null;
  title: string;
  author: string | null;
  extractedText: string;
  language: string | null;
  wordCount: number;
  characterCount: number;
  extractionMethod: string;
}

export const MIN_USABLE_CHARS = 200;

/** Collapses whitespace but keeps paragraph breaks. */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/ /g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function countWords(text: string): number {
  const matches = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return matches ? matches.length : 0;
}

export function deriveTitle(raw: RawExtraction, text: string): string {
  const explicit = raw.title?.trim();
  if (explicit) return explicit.slice(0, 200);
  const firstLine = text.split("\n").map((l) => l.trim()).find((l) => l.length >= 8 && l.length <= 140);
  if (firstLine) return firstLine.replace(/[#*_>]+/g, "").trim();
  if (raw.originalFileName) return raw.originalFileName.replace(/\.[^.]+$/, "");
  return raw.sourceName;
}

export function normalizeContent(raw: RawExtraction): NormalizedContent {
  const extractedText = cleanText(raw.text);
  return {
    sourceType: raw.sourceType,
    sourceName: raw.sourceName.trim().slice(0, 200) || "Untitled source",
    sourceUrl: raw.sourceUrl?.trim() || null,
    originalFileName: raw.originalFileName?.trim() || null,
    title: deriveTitle(raw, extractedText),
    author: raw.author?.trim() || null,
    extractedText,
    language: raw.language?.trim().toLowerCase().slice(0, 8) || null,
    wordCount: countWords(extractedText),
    characterCount: extractedText.length,
    extractionMethod: raw.extractionMethod,
  };
}

/** Light markdown stripping so headings/links don't pollute the prose. */
export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1")
    .replace(/^\s*\|.*\|\s*$/gm, (row) => row.replace(/\|/g, " "))
    .replace(/^-{3,}$/gm, "");
}
