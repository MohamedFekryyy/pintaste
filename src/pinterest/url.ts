import type { FetchImpl } from "../types.js";

export type ParsedPinterestTarget =
  | { kind: "profile"; username: string; canonicalUrl: string }
  | { kind: "board"; username: string; boardSlug: string; canonicalUrl: string }
  | {
      kind: "section";
      username: string;
      boardSlug: string;
      sectionSlug: string;
      canonicalUrl: string;
    }
  | { kind: "v5-board"; boardId: string; canonicalUrl: string };

const PINTEREST_HOST_RE = /^(?:[a-z]{2,3}\.)?pinterest\.(?:com|co\.[a-z]{2}|[a-z]{2,3})$/i;
const RESERVED_SEGMENTS = new Set([
  "pin",
  "ideas",
  "search",
  "today",
  "explore",
  "settings",
  "business",
  "login",
  "signup",
  "_",
  "oauth",
]);

/** Sanitizes an arbitrary string into a safe path-segment slug ([a-z0-9-]+). */
export function toSafeSlug(value: string): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "collection";
}

function cleanSegment(seg: string): string {
  return decodeURIComponent(seg).replace(/\.rss$/i, "").trim();
}

export function parsePinterestInputSync(rawInput: string): ParsedPinterestTarget {
  const input = rawInput.trim();
  if (!input) {
    throw new Error("Pinterest input cannot be empty.");
  }

  if (input.startsWith("v5:board:")) {
    const boardId = input.slice("v5:board:".length).trim();
    if (!/^\d+$/.test(boardId)) {
      throw new Error(`Invalid v5 board specifier: "${input}". Expected numeric id after v5:board:.`);
    }
    return { kind: "v5-board", boardId, canonicalUrl: `v5:board:${boardId}` };
  }

  if (/^\d{6,}$/.test(input)) {
    return { kind: "v5-board", boardId: input, canonicalUrl: `v5:board:${input}` };
  }

  if (/^@[a-zA-Z0-9._-]+$/.test(input)) {
    const username = input.slice(1);
    return {
      kind: "profile",
      username,
      canonicalUrl: `https://www.pinterest.com/${username}/`,
    };
  }

  let parsedUrl: URL;
  try {
    const withScheme = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    parsedUrl = new URL(withScheme);
  } catch {
    throw new Error(
      `Invalid Pinterest URL or handle: "${rawInput}". Pass a Pinterest profile/board/section URL, @username, or v5:board:<id>.`,
    );
  }

  const host = parsedUrl.hostname.replace(/^www\./i, "").toLowerCase();
  if (!PINTEREST_HOST_RE.test(host)) {
    throw new Error(
      `Host "${parsedUrl.hostname}" is not a recognized Pinterest domain. Pass a pinterest.* URL, @username, or v5:board:<id>.`,
    );
  }

  const segments = parsedUrl.pathname
    .split("/")
    .map((s) => cleanSegment(s))
    .filter(Boolean);

  if (segments.length === 0) {
    throw new Error(`Pinterest URL "${rawInput}" does not specify a username or board.`);
  }

  const firstLower = segments[0].toLowerCase();
  if (RESERVED_SEGMENTS.has(firstLower)) {
    throw new Error(
      `Unsupported Pinterest path "/${segments.join("/")}". Pass a profile, board, or section URL.`,
    );
  }

  const username = segments[0];
  if (segments.length === 1 || (segments.length === 2 && segments[1].toLowerCase() === "feed")) {
    return {
      kind: "profile",
      username,
      canonicalUrl: `https://www.pinterest.com/${username}/`,
    };
  }

  const boardSlug = segments[1];
  if (segments.length === 2) {
    return {
      kind: "board",
      username,
      boardSlug,
      canonicalUrl: `https://www.pinterest.com/${username}/${boardSlug}/`,
    };
  }

  const sectionSlug = segments[2];
  return {
    kind: "section",
    username,
    boardSlug,
    sectionSlug,
    canonicalUrl: `https://www.pinterest.com/${username}/${boardSlug}/${sectionSlug}/`,
  };
}

export async function resolvePinterestInput(
  rawInput: string,
  fetchImpl: FetchImpl = fetch,
): Promise<ParsedPinterestTarget> {
  const trimmed = rawInput.trim();
  if (/^(?:https?:\/\/)?(?:www\.)?pin\.it\//i.test(trimmed)) {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const res = await fetchImpl(withScheme, { redirect: "follow" });
    return parsePinterestInputSync(res.url);
  }
  return parsePinterestInputSync(trimmed);
}

export function defaultSlugForTarget(target: ParsedPinterestTarget): string {
  switch (target.kind) {
    case "profile":
      return toSafeSlug(`${target.username}-profile`);
    case "board":
      return toSafeSlug(target.boardSlug);
    case "section":
      return toSafeSlug(`${target.boardSlug}-${target.sectionSlug}`);
    case "v5-board":
      return toSafeSlug(`board-${target.boardId}`);
  }
}

export function isPinterestInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("v5:board:") || /^@[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return true;
  }
  if (/^(?:https?:\/\/)?(?:www\.)?pin\.it\//i.test(trimmed)) {
    return true;
  }
  if (/^https?:\/\//i.test(trimmed) || /^(?:[a-z]{2,3}\.)?pinterest\./i.test(trimmed)) {
    try {
      parsePinterestInputSync(trimmed);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
