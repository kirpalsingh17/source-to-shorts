/**
 * Document text extraction (server-only): PDF, DOCX, TXT, Markdown.
 *
 * The declared MIME type from the browser is ignored; the real type is taken
 * from the file's magic bytes / extension so a mislabelled file cannot pick
 * the wrong parser.
 */

import "server-only";

import path from "node:path";

import { MAX_UPLOAD_BYTES } from "@/lib/config/models";
import { AppError, sanitizeDetail } from "@/lib/domain/errors";
import { normalizeContent, stripMarkdown, type NormalizedContent } from "./normalize";

export { MAX_UPLOAD_BYTES };
export const ACCEPTED_EXTENSIONS = [".pdf", ".docx", ".txt", ".md", ".markdown"] as const;

type DocumentKind = "pdf" | "docx" | "txt" | "md";

function detectKind(buffer: Buffer, fileName: string): DocumentKind {
  const ext = path.extname(fileName).toLowerCase();
  const head = buffer.subarray(0, 4).toString("latin1");
  if (head.startsWith("%PDF")) return "pdf";
  if (head.startsWith("PK") && ext === ".docx") return "docx";
  if (ext === ".pdf") {
    throw new AppError("This file has a .pdf name but isn't a valid PDF.", { category: "VALIDATION" });
  }
  if (ext === ".docx") {
    throw new AppError("This file has a .docx name but isn't a valid Word document.", { category: "VALIDATION" });
  }
  if (ext === ".md" || ext === ".markdown") return "md";
  if (ext === ".txt") return "txt";
  throw new AppError("Unsupported file type. Upload a PDF, DOCX, TXT or Markdown file.", { category: "VALIDATION" });
}

async function extractPdf(buffer: Buffer): Promise<{ text: string; title: string | null; author: string | null }> {
  // pdf-parse's package entry runs a debug harness when imported at module
  // scope in some bundlers; importing the library file directly avoids that.
  const pdfParse = (await import("pdf-parse/lib/pdf-parse.js")).default as (
    data: Buffer,
  ) => Promise<{ text: string; info?: { Title?: string; Author?: string } }>;
  const result = await pdfParse(buffer);
  return {
    text: result.text,
    title: result.info?.Title?.trim() || null,
    author: result.info?.Author?.trim() || null,
  };
}

async function extractDocx(buffer: Buffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}

function decodeText(buffer: Buffer): string {
  // Strip a UTF-8 BOM if present.
  const text = buffer.toString("utf8");
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export async function extractDocument(input: { buffer: Buffer; fileName: string }): Promise<NormalizedContent> {
  if (input.buffer.length === 0) {
    throw new AppError("The uploaded file is empty.", { category: "VALIDATION" });
  }
  if (input.buffer.length > MAX_UPLOAD_BYTES) {
    throw new AppError("That file is larger than the 20 MB limit for this POC.", { category: "VALIDATION" });
  }

  const safeName = path.basename(input.fileName).slice(0, 180) || "document";
  const kind = detectKind(input.buffer, safeName);

  let text = "";
  let title: string | null = null;
  let author: string | null = null;
  let method: string = kind;

  try {
    if (kind === "pdf") {
      const pdf = await extractPdf(input.buffer);
      text = pdf.text;
      title = pdf.title;
      author = pdf.author;
      method = "pdf-parse";
    } else if (kind === "docx") {
      text = await extractDocx(input.buffer);
      method = "mammoth";
    } else if (kind === "md") {
      text = stripMarkdown(decodeText(input.buffer));
      method = "markdown";
    } else {
      text = decodeText(input.buffer);
      method = "plain-text";
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("We couldn't read that file. It may be corrupted, encrypted or image-only.", {
      category: "EXTRACTION",
      technicalDetail: sanitizeDetail(error),
      cause: error,
    });
  }

  if (text.trim().length < 50) {
    throw new AppError(
      kind === "pdf"
        ? "This PDF contains almost no selectable text (it may be scanned images). Try a text-based PDF."
        : "This file contains almost no text.",
      { category: "EXTRACTION", retryable: false },
    );
  }

  return normalizeContent({
    sourceType: "DOCUMENT",
    sourceName: safeName,
    originalFileName: safeName,
    title,
    author,
    text,
    extractionMethod: method,
  });
}
