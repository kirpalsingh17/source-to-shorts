/**
 * WordPress article extraction (server-only).
 *
 * Strategy (simple, POC-level):
 *   1. WordPress REST API by slug   GET {origin}/wp-json/wp/v2/posts?slug=…
 *      (then /pages) - clean HTML content + title + author.
 *   2. Fallback: fetch the page and pull the main article body with cheerio
 *      using common WordPress/theme selectors, then convert HTML to text.
 */

import "server-only";

import * as cheerio from "cheerio";

import { AppError, sanitizeDetail } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";
import { normalizeContent, type NormalizedContent } from "./normalize";
import { FETCH_HEADERS, fetchWithTimeout, parsePublicUrl } from "./url";

const BLOCK_TAGS = new Set(["p", "div", "section", "article", "li", "br", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "tr", "figcaption"]);
const NOISE_SELECTORS =
  "script,style,noscript,nav,footer,header,aside,form,iframe,svg,.sharedaddy,.jp-relatedposts,.wp-block-buttons,.comments-area,#comments,.navigation,.post-navigation,.related-posts,.advert,.ad,.cookie";

function htmlToText(html: string): string {
  const $ = cheerio.load(html);
  $(NOISE_SELECTORS).remove();
  const parts: string[] = [];

  const walk = (node: cheerio.Cheerio<import("domhandler").AnyNode>) => {
    node.contents().each((_i, child) => {
      if (child.type === "text") {
        parts.push($(child).text());
      } else if (child.type === "tag") {
        const tag = child.name.toLowerCase();
        const isBlock = BLOCK_TAGS.has(tag);
        if (isBlock) parts.push("\n");
        if (tag === "li") parts.push("• ");
        walk($(child));
        if (isBlock) parts.push("\n");
      }
    });
  };
  walk($.root());
  return parts.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function slugFromPath(pathname: string): string | null {
  const segments = pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  if (!last || /\.(html?|php)$/i.test(last) === false && /^\d+$/.test(last)) return null;
  return last.replace(/\.(html?|php)$/i, "");
}

interface WpPost {
  title?: { rendered?: string };
  content?: { rendered?: string };
  excerpt?: { rendered?: string };
  date?: string;
  link?: string;
  _embedded?: { author?: { name?: string }[] };
}

/** WordPress may live at the origin or in a subdirectory (e.g. /news/). */
function restRoots(url: URL): string[] {
  const segments = url.pathname.split("/").filter(Boolean);
  const roots = [url.origin];
  if (segments.length > 1) roots.unshift(`${url.origin}/${segments[0]}`);
  return roots;
}

async function tryRestApi(url: URL): Promise<{ title: string; text: string; author: string | null } | null> {
  const slug = slugFromPath(url.pathname);
  if (!slug) return null;
  const attempts = restRoots(url).flatMap((root) => ["posts", "pages"].map((type) => ({ root, type })));
  for (const { root, type } of attempts) {
    const api = `${root}/wp-json/wp/v2/${type}?slug=${encodeURIComponent(slug)}&_embed=author&per_page=1`;
    try {
      const res = await fetchWithTimeout(api, { headers: { ...FETCH_HEADERS, accept: "application/json" } }, 15_000);
      if (!res.ok) continue;
      const json = (await res.json()) as WpPost[];
      const post = Array.isArray(json) ? json[0] : null;
      if (!post?.content?.rendered) continue;
      const text = htmlToText(post.content.rendered);
      if (text.length < 200) continue;
      return {
        title: cheerio.load(post.title?.rendered ?? "").text().trim() || slug,
        text,
        author: post._embedded?.author?.[0]?.name?.trim() || null,
      };
    } catch (error) {
      logger.warn("wordpress.rest.failed", { type, detail: sanitizeDetail(error, 160) });
    }
  }
  return null;
}

async function tryHtml(url: URL): Promise<{ title: string; text: string; author: string | null }> {
  let res: Response;
  try {
    res = await fetchWithTimeout(url.toString(), { headers: FETCH_HEADERS }, 20_000);
  } catch (error) {
    throw new AppError("We couldn't reach that URL. Check it and try again.", {
      category: "EXTRACTION",
      technicalDetail: sanitizeDetail(error),
      cause: error,
    });
  }
  if (!res.ok) {
    throw new AppError(`The site responded with HTTP ${res.status}. Check the URL is public and try again.`, {
      category: "EXTRACTION",
      technicalDetail: `GET ${url.hostname}${url.pathname} -> ${res.status}`,
    });
  }
  const html = await res.text();
  const $ = cheerio.load(html);
  const title =
    $('meta[property="og:title"]').attr("content")?.trim() ||
    $("h1").first().text().trim() ||
    $("title").text().trim() ||
    url.pathname;
  const author =
    $('meta[name="author"]').attr("content")?.trim() ||
    $('[rel="author"]').first().text().trim() ||
    $(".author-name, .byline .author, .entry-author").first().text().trim() ||
    null;

  const candidates = [".entry-content", "article .post-content", ".post-content", "article", "main", '[role="main"]', "body"];
  let best = "";
  for (const selector of candidates) {
    const el = $(selector).first();
    if (!el.length) continue;
    const text = htmlToText($.html(el));
    if (text.length > best.length) best = text;
    if (best.length > 1500) break;
  }
  return { title, text: best, author: author || null };
}

export async function extractWordPress(rawUrl: string): Promise<NormalizedContent> {
  const url = parsePublicUrl(rawUrl);

  const viaRest = await tryRestApi(url);
  const result = viaRest ?? (await tryHtml(url));

  if (result.text.trim().length < 200) {
    throw new AppError(
      "We couldn't find an article body on that page. Make sure the link points at a public post and try again.",
      { category: "EXTRACTION", technicalDetail: `Extracted ${result.text.trim().length} characters` },
    );
  }

  return normalizeContent({
    sourceType: "WORDPRESS",
    sourceName: result.title || url.hostname,
    sourceUrl: url.toString(),
    title: result.title,
    author: result.author,
    text: result.text,
    extractionMethod: viaRest ? "wp-rest-api" : "html-article",
  });
}
