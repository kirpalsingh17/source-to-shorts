/**
 * URL sanitisation shared by the WordPress and YouTube extractors (server-only).
 *
 * Only http(s) URLs to public hosts are fetched; loopback, link-local and
 * private ranges are refused so the extractor cannot be pointed at internal
 * services.
 */

import "server-only";

import { AppError } from "@/lib/domain/errors";

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|::1|172\.(1[6-9]|2\d|3[01])\.)/i;

export function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new AppError("That doesn't look like a valid URL.", { category: "VALIDATION" });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AppError("Only http and https URLs are supported.", { category: "VALIDATION" });
  }
  if (PRIVATE_HOST.test(url.hostname) || url.hostname.endsWith(".local") || url.hostname.endsWith(".internal")) {
    throw new AppError("URLs pointing at local or private networks can't be used.", { category: "VALIDATION" });
  }
  url.hash = "";
  return url;
}

export const FETCH_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 source-to-shorts/0.1",
  accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.8",
};

export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}
