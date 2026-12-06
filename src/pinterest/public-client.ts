import type {
  FetchImpl,
  NormalizedCollection,
  NormalizedPin,
  PublicBoardSummary,
} from "../types.js";
import {
  defaultSlugForTarget,
  toSafeSlug,
  type ParsedPinterestTarget,
} from "./url.js";

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

interface InitialPropsPayload {
  initialReduxState?: {
    boards?: Record<string, RawBoard>;
    boardsections?: Record<string, RawSection>;
    pins?: Record<string, RawPin>;
    users?: Record<string, RawUser>;
  };
}

interface RawBoard {
  id?: string;
  name?: string;
  url?: string;
  description?: string;
  pin_count?: number;
  privacy?: string;
  image_cover_hd_url?: string;
  image_thumbnail_url?: string;
}

interface RawSection {
  id?: string;
  title?: string;
  slug?: string;
  pin_count?: number;
}

interface RawPinImage {
  url?: string;
  width?: number;
  height?: number;
}

interface RawPin {
  id?: string;
  title?: string;
  grid_title?: string;
  description?: string;
  dominant_color?: string;
  link?: string;
  domain?: string;
  images?: Record<string, RawPinImage>;
}

interface RawUser {
  username?: string;
  full_name?: string;
  about?: string;
  pin_count?: number;
}

interface RssFeedResult {
  title?: string;
  description?: string;
  items: NormalizedPin[];
}

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    );
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? decodeXmlEntities(match[1]).trim() : "";
}

export function upgradePinimgUrl(url: string, size: "736x" | "474x" = "736x"): string {
  if (!url) return url;
  return url.replace(
    /(https?:\/\/i\.pinimg\.com\/)(?:236x|474x|564x)(\/)/i,
    `$1${size}$2`,
  );
}

export function parsePinterestRss(xml: string): RssFeedResult {
  const channelMatch = xml.match(/<channel>([\s\S]*?)<\/channel>/i);
  const channelBody = channelMatch ? channelMatch[1] : xml;
  const headerPart = channelBody.split(/<item>/i)[0] ?? "";
  const title = extractTag(headerPart, "title");
  const description = extractTag(headerPart, "description");

  const items: NormalizedPin[] = [];
  const itemMatches = channelBody.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const match of itemMatches) {
    const body = match[1];
    const itemTitle = extractTag(body, "title");
    const link = extractTag(body, "link") || extractTag(body, "guid");
    const rawDesc = extractTag(body, "description");
    const pubDate = extractTag(body, "pubDate");

    const imgMatch = rawDesc.match(/<img[^>]+src=["']([^"']+)["']/i);
    const thumbUrl = imgMatch ? imgMatch[1] : "";
    const imageUrl = upgradePinimgUrl(thumbUrl, "736x");

    const textOnly = rawDesc.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const idMatch = link.match(/\/pin\/([^/]+)\/?/);
    const id = idMatch ? idMatch[1] : toSafeSlug(link || itemTitle || String(items.length + 1));

    if (!imageUrl && !thumbUrl) continue;

    items.push({
      id,
      title: itemTitle,
      description: textOnly && textOnly !== itemTitle ? textOnly : "",
      url: link || `https://www.pinterest.com/pin/${id}/`,
      imageUrl: imageUrl || thumbUrl,
      thumbUrl: thumbUrl || imageUrl,
      pubDate: pubDate || undefined,
    });
  }

  return { title: title || undefined, description: description || undefined, items };
}

export function parseInitialPropsFromHtml(html: string): InitialPropsPayload | null {
  const openTag = html.match(/<script[^>]*id=["']__PWS_INITIAL_PROPS__["'][^>]*>/i);
  if (!openTag || openTag.index === undefined) return null;
  const startOffset = openTag.index + openTag[0].length;
  const jsonStart = html.indexOf("{", startOffset);
  if (jsonStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = jsonStart; i < html.length; i++) {
    const ch = html[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      if (inString) escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(jsonStart, i + 1)) as InitialPropsPayload;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractDomain(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return undefined;
  }
}

function normalizeRawPin(raw: RawPin, fallbackId: string): NormalizedPin | null {
  const id = String(raw.id || fallbackId);
  const images = raw.images ?? {};
  const best = images["736x"] ?? images["orig"] ?? images["474x"] ?? images["236x"];
  const thumb = images["236x"] ?? images["474x"] ?? best;
  const imageUrl = best?.url;
  if (!imageUrl) return null;

  const title = (raw.title || raw.grid_title || "").trim();
  const description = (raw.description || "").trim();
  const link = raw.link?.trim() || undefined;

  return {
    id,
    title,
    description,
    url: `https://www.pinterest.com/pin/${id}/`,
    imageUrl,
    thumbUrl: thumb?.url ?? imageUrl,
    width: best?.width,
    height: best?.height,
    dominantColor: raw.dominant_color,
    link,
    domain: raw.domain || extractDomain(link),
  };
}

function normalizeBoardSummary(board: RawBoard, username: string): PublicBoardSummary {
  const urlPath = board.url || `/${username}/${toSafeSlug(board.name || "board")}/`;
  const parts = urlPath.split("/").filter(Boolean);
  const slug = parts[1] ? toSafeSlug(parts[1]) : toSafeSlug(board.name || "board");
  return {
    id: board.id,
    name: board.name || slug,
    slug,
    url: `https://www.pinterest.com${urlPath.startsWith("/") ? urlPath : `/${urlPath}`}`,
    description: (board.description || "").trim(),
    pinCount: typeof board.pin_count === "number" ? board.pin_count : 0,
    privacy: board.privacy || "public",
    coverUrl: board.image_cover_hd_url || board.image_thumbnail_url,
  };
}

function mergeRssMetadata(pins: NormalizedPin[], rssItems: NormalizedPin[]): NormalizedPin[] {
  if (pins.length === 0) return rssItems;
  if (rssItems.length === 0) return pins;

  const byId = new Map(rssItems.map((item) => [item.id, item]));
  const merged = pins.map((pin) => {
    const rss = byId.get(pin.id);
    if (!rss) return pin;
    return {
      ...pin,
      title: pin.title || rss.title,
      description: pin.description || rss.description,
      pubDate: pin.pubDate || rss.pubDate,
    };
  });

  const existingIds = new Set(merged.map((p) => p.id));
  for (const rss of rssItems) {
    if (!existingIds.has(rss.id)) {
      merged.push(rss);
    }
  }
  return merged;
}

export interface PublicFetchOptions {
  fetchImpl?: FetchImpl;
  slug?: string;
}

const FETCH_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchImpl,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPublicPinterestCollection(
  target: Exclude<ParsedPinterestTarget, { kind: "v5-board" }>,
  options: PublicFetchOptions = {},
): Promise<NormalizedCollection> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers = {
    "User-Agent": BROWSER_UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };

  const rssUrl =
    target.kind === "profile"
      ? `https://www.pinterest.com/${encodeURIComponent(target.username)}/feed.rss`
      : target.kind === "board"
        ? `https://www.pinterest.com/${encodeURIComponent(target.username)}/${encodeURIComponent(target.boardSlug)}.rss`
        : null;

  let htmlErr: unknown;
  let rssErr: unknown;
  const [htmlRes, rssRes] = await Promise.all([
    fetchWithTimeout(target.canonicalUrl, headers, fetchImpl).catch((err: unknown) => {
      htmlErr = err;
      return null;
    }),
    rssUrl
      ? fetchWithTimeout(rssUrl, headers, fetchImpl).catch((err: unknown) => {
          rssErr = err;
          return null;
        })
      : Promise.resolve(null),
  ]);

  if (!htmlRes && !rssRes && (htmlErr || rssErr)) {
    const err = htmlErr ?? rssErr;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Network error fetching ${target.canonicalUrl}: ${msg}`);
  }

  let htmlProps: InitialPropsPayload | null = null;
  let htmlStatus = 0;
  if (htmlRes) {
    htmlStatus = htmlRes.status;
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      htmlProps = parseInitialPropsFromHtml(html);
    }
  }

  let rssData: RssFeedResult = { items: [] };
  if (rssRes && rssRes.ok) {
    const xml = await rssRes.text();
    if (xml.includes("<channel>")) {
      rssData = parsePinterestRss(xml);
    }
  }

  const state = htmlProps?.initialReduxState;
  const rawPins = Object.entries(state?.pins ?? {})
    .map(([key, pin]) => normalizeRawPin(pin, key))
    .filter((p): p is NormalizedPin => p !== null);

  const mergedPins = mergeRssMetadata(rawPins, rssData.items);

  const rawBoards = Object.values(state?.boards ?? {});
  const childBoards =
    target.kind === "profile"
      ? rawBoards.map((b) => normalizeBoardSummary(b, target.username))
      : undefined;

  const primaryBoard = rawBoards[0];
  const boardExistsButEmpty =
    (target.kind === "board" || target.kind === "section") &&
    Boolean(primaryBoard || rssData.title);

  if (mergedPins.length === 0 && (!childBoards || childBoards.length === 0) && !boardExistsButEmpty) {
    const hint =
      htmlStatus === 404 || htmlStatus === 403
        ? "This board or profile may be secret/private or nonexistent. Connect Pinterest API v5 OAuth (`pintaste auth`) to read secret boards."
        : "No public pins were returned by Pinterest for this URL.";
    throw new Error(`Could not fetch public Pinterest data from ${target.canonicalUrl}. ${hint}`);
  }
  const primarySection =
    target.kind === "section"
      ? Object.values(state?.boardsections ?? {}).find(
          (s) => toSafeSlug(s.slug || s.title || "") === toSafeSlug(target.sectionSlug),
        ) ?? Object.values(state?.boardsections ?? {})[0]
      : undefined;

  const rawUser = Object.values(state?.users ?? {}).find((u) => u.username || u.full_name);

  let name = rssData.title || target.username;
  let description = rssData.description || "";
  let pinCount = mergedPins.length;

  if (target.kind === "board" && primaryBoard) {
    name = primaryBoard.name || rssData.title || target.boardSlug;
    description = primaryBoard.description || rssData.description || "";
    pinCount =
      typeof primaryBoard.pin_count === "number" ? primaryBoard.pin_count : mergedPins.length;
  } else if (target.kind === "section") {
    name =
      primarySection?.title ||
      `${primaryBoard?.name || target.boardSlug} · ${target.sectionSlug}`;
    description = primaryBoard?.description || "";
    pinCount =
      typeof primarySection?.pin_count === "number"
        ? primarySection.pin_count
        : mergedPins.length;
  } else if (target.kind === "profile") {
    name = rawUser?.full_name || rssData.title || `@${target.username}`;
    description = rawUser?.about || rssData.description || "";
    pinCount =
      typeof rawUser?.pin_count === "number" ? rawUser.pin_count : mergedPins.length;
  }

  return {
    slug: options.slug ? toSafeSlug(options.slug) : defaultSlugForTarget(target),
    kind: target.kind,
    source: "public",
    sourceUrl: target.canonicalUrl,
    username: target.username,
    boardSlug: target.kind === "board" || target.kind === "section" ? target.boardSlug : undefined,
    sectionSlug: target.kind === "section" ? target.sectionSlug : undefined,
    boardId: primaryBoard?.id,
    name: name.trim(),
    description: description.trim(),
    pinCount,
    fetchedAt: new Date().toISOString(),
    pins: mergedPins,
    childBoards,
  };
}
