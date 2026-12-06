import { PRODUCTION_BASE_URL } from "../config.js";
import type {
  FetchImpl,
  NormalizedCollection,
  NormalizedPin,
  PublicBoardSummary,
} from "../types.js";
import { toSafeSlug } from "./url.js";

interface PinterestErrorBody {
  code?: number;
  message?: string;
  [key: string]: unknown;
}

function redactAndTruncate(text: string, token?: string): string {
  let out = text.replace(/\s+/g, " ").trim();
  if (token) {
    out = out.split(token).join("[REDACTED]");
  }
  out = out.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  return out.length > 300 ? `${out.slice(0, 300)}...` : out;
}

export class PinterestApiError extends Error {
  readonly status: number;
  readonly code: number | undefined;
  readonly endpoint: string;
  readonly body: unknown;

  constructor(status: number, endpoint: string, body: unknown, tokenToRedact?: string) {
    const parsed = (body ?? {}) as PinterestErrorBody;
    const rawDetail =
      typeof parsed.message === "string" && parsed.message.length > 0
        ? parsed.message
        : typeof body === "string" && body.length > 0
          ? body
          : "no error message returned";
    const detail = redactAndTruncate(rawDetail, tokenToRedact);
    super(`Pinterest API ${status} on ${endpoint}: ${detail}`);
    this.name = "PinterestApiError";
    this.status = status;
    this.code = typeof parsed.code === "number" ? parsed.code : undefined;
    this.endpoint = endpoint;
    this.body = body;
  }
}

export function v5ErrorHint(error: PinterestApiError): string {
  switch (error.status) {
    case 401:
      return "The access token is missing, expired or malformed. Re-run `pintaste auth` or refresh the token.";
    case 403:
      return "The token lacks the required scope (boards:read, pins:read, or *_secret) or the Pinterest app is in Trial access.";
    case 404:
      return "The board or pin does not exist or is invisible to this authenticated account.";
    case 429:
      return "Rate limited by Pinterest after retries. Wait or lower the requested pin limit.";
    default:
      return "Inspect the full Pinterest API error payload.";
  }
}

type QueryValue = string | number | boolean | string[] | undefined | null;

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: Record<string, QueryValue>;
  body?: unknown;
  accessToken?: string;
}

export interface PinterestV5ClientOptions {
  accessToken?: string;
  baseUrl?: string;
  maxRetries?: number;
  fetchImpl?: FetchImpl;
}

interface V5Board {
  id: string;
  name: string;
  description?: string;
  privacy?: string;
  pin_count?: number;
  media?: { image_cover_url?: string };
}

interface V5Section {
  id: string;
  name: string;
}

interface V5Pin {
  id: string;
  title?: string;
  description?: string;
  link?: string;
  dominant_color?: string;
  board_id?: string;
  media?: {
    images?: Record<string, { width?: number; height?: number; url?: string }>;
  };
}

interface PaginatedResponse<T> {
  items: T[];
  bookmark?: string;
}

const MAX_RETRY_AFTER_MS = 5_000;
const MAX_TOTAL_RETRY_SLEEP_MS = 20_000;
const REQUEST_TIMEOUT_MS = 15_000;

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }
  const timestamp = Date.parse(header);
  if (!Number.isNaN(timestamp)) {
    return Math.min(Math.max(0, timestamp - Date.now()), MAX_RETRY_AFTER_MS);
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class PinterestV5Client {
  private readonly defaultToken: string | undefined;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly fetchImpl: FetchImpl;

  constructor(options: PinterestV5ClientOptions = {}) {
    this.defaultToken = options.accessToken;
    this.baseUrl = (options.baseUrl ?? PRODUCTION_BASE_URL).replace(/\/+$/, "");
    this.maxRetries = Math.max(1, options.maxRetries ?? 3);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  hasToken(override?: string): boolean {
    return Boolean(override ?? this.defaultToken);
  }

  async request<T = unknown>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const token = options.accessToken ?? this.defaultToken;
    if (!token) {
      throw new Error(
        "No Pinterest API v5 access token configured. Set PINTEREST_ACCESS_TOKEN or run `pintaste auth`.",
      );
    }
    if (/[\r\n\0]/.test(token)) {
      throw new Error(
        "Invalid Pinterest access token format (contains whitespace or control characters).",
      );
    }

    const url = new URL(`${this.baseUrl}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value === undefined || value === null) continue;
        if (Array.isArray(value)) {
          if (value.length > 0) url.searchParams.set(key, value.join(","));
        } else {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    };

    let bodyString: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyString = JSON.stringify(options.body);
    }

    let sleptMs = 0;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          method: options.method ?? "GET",
          headers,
          body: bodyString,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (response.ok) {
        if (response.status === 204) return undefined as T;
        const text = await response.text();
        return (text ? JSON.parse(text) : undefined) as T;
      }

      const retryable = response.status === 429 || response.status >= 500;
      const retryAfter = parseRetryAfterMs(response.headers.get("retry-after"));
      const backoff = Math.min(1000 * 2 ** (attempt - 1), 8000);
      const delayMs = retryAfter ?? backoff;
      if (retryable && attempt < this.maxRetries && sleptMs + delayMs <= MAX_TOTAL_RETRY_SLEEP_MS) {
        sleptMs += delayMs;
        await sleep(delayMs);
        continue;
      }

      const text = await response.text();
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        // leave raw text
      }
      throw new PinterestApiError(response.status, endpoint, parsed, token);
    }

    throw new Error(`Unreachable retry loop end on ${endpoint}`);
  }

  async getUserAccount(): Promise<Record<string, unknown>> {
    return this.request("/user_account");
  }

  async listBoards(opts: { page_size?: number; bookmark?: string; privacy?: string } = {}): Promise<
    PaginatedResponse<V5Board>
  > {
    return this.request("/boards", { query: opts });
  }

  async getBoard(boardId: string): Promise<V5Board> {
    return this.request(`/boards/${encodeURIComponent(boardId)}`);
  }

  async listBoardSections(
    boardId: string,
    opts: { page_size?: number; bookmark?: string } = {},
  ): Promise<PaginatedResponse<V5Section>> {
    return this.request(`/boards/${encodeURIComponent(boardId)}/sections`, { query: opts });
  }

  async listBoardPins(
    boardId: string,
    opts: { page_size?: number; bookmark?: string } = {},
  ): Promise<PaginatedResponse<V5Pin>> {
    return this.request(`/boards/${encodeURIComponent(boardId)}/pins`, { query: opts });
  }

  async listSectionPins(
    boardId: string,
    sectionId: string,
    opts: { page_size?: number; bookmark?: string } = {},
  ): Promise<PaginatedResponse<V5Pin>> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/sections/${encodeURIComponent(sectionId)}/pins`,
      { query: opts },
    );
  }

  async searchMyPins(
    query: string,
    opts: { page_size?: number; bookmark?: string } = {},
  ): Promise<PaginatedResponse<V5Pin>> {
    return this.request("/search/pins", { query: { query, ...opts } });
  }

  async listPins(opts: { page_size?: number; bookmark?: string } = {}): Promise<
    PaginatedResponse<V5Pin>
  > {
    return this.request("/pins", { query: opts });
  }

  async fetchBoardAsCollection(
    boardId: string,
    options: { slug?: string; limit?: number } = {},
  ): Promise<NormalizedCollection> {
    const board = await this.getBoard(boardId);
    const rawLimit =
      typeof options.limit === "number" && Number.isFinite(options.limit)
        ? Math.floor(options.limit)
        : 25;
    const pageSize = Math.min(250, Math.max(1, rawLimit));
    const pinsResp = await this.listBoardPins(boardId, { page_size: pageSize });

    const pins: NormalizedPin[] = [];
    for (const raw of pinsResp.items ?? []) {
      const normalized = normalizeV5Pin(raw);
      if (normalized) pins.push(normalized);
    }

    return {
      slug: options.slug ? toSafeSlug(options.slug) : toSafeSlug(board.name || `board-${board.id}`),
      kind: "board",
      source: "v5",
      sourceUrl: `v5:board:${board.id}`,
      boardId: board.id,
      name: board.name,
      description: (board.description || "").trim(),
      pinCount: typeof board.pin_count === "number" ? board.pin_count : pins.length,
      fetchedAt: new Date().toISOString(),
      pins,
    };
  }

  async listBoardSummaries(): Promise<PublicBoardSummary[]> {
    const resp = await this.listBoards({ page_size: 100, privacy: "PUBLIC_AND_SECRET" });
    return (resp.items ?? []).map((b) => ({
      id: b.id,
      name: b.name,
      slug: toSafeSlug(b.name || b.id),
      url: `v5:board:${b.id}`,
      description: (b.description || "").trim(),
      pinCount: typeof b.pin_count === "number" ? b.pin_count : 0,
      privacy: b.privacy || "PUBLIC",
      coverUrl: b.media?.image_cover_url,
    }));
  }
}

export function normalizeV5Pin(raw: V5Pin): NormalizedPin | null {
  const images = raw.media?.images ?? {};
  const best =
    images["600x"] ??
    images["1200x"] ??
    images["originals"] ??
    images["400x300"] ??
    Object.values(images)[0];
  const thumb = images["150x150"] ?? images["400x300"] ?? best;
  if (!best?.url) return null;

  let domain: string | undefined;
  if (raw.link) {
    try {
      domain = new URL(raw.link).hostname.replace(/^www\./i, "");
    } catch {
      // ignore invalid URL
    }
  }

  return {
    id: raw.id,
    title: (raw.title || "").trim(),
    description: (raw.description || "").trim(),
    url: `https://www.pinterest.com/pin/${raw.id}/`,
    imageUrl: best.url,
    thumbUrl: thumb?.url ?? best.url,
    width: best.width,
    height: best.height,
    dominantColor: raw.dominant_color,
    link: raw.link,
    domain,
  };
}
