import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseOpenMode, type OpenMode } from "./taste/open.js";

export const PRODUCTION_BASE_URL = "https://api.pinterest.com/v5";
export const SANDBOX_BASE_URL = "https://api-sandbox.pinterest.com/v5";

/** HTTP mode answers without a login by default, so only this machine can reach it unless PINTASTE_HOST says otherwise. */
export const DEFAULT_HTTP_HOST = "127.0.0.1";

export type ChannelMode = "auto" | "on" | "off";

export function parseChannelMode(raw: string | undefined): ChannelMode {
  const v = raw?.trim().toLowerCase();
  if (v === "on" || v === "1" || v === "true" || v === "force") return "on";
  if (v === "off" || v === "0" || v === "false" || v === "no") return "off";
  return "auto";
}

export interface PintasteConfig {
  accessToken?: string;
  appId?: string;
  appSecret?: string;
  redirectUri?: string;
  baseUrl: string;
  maxRetries: number;
  publicBaseUrl?: string;
  authSecret?: string;
  requireAuth: boolean;
  port: number;
  /** Address the HTTP server listens on. Loopback unless the person opts in to network access. */
  host: string;
  pintasteHome: string;
  ttlSeconds: number;
  pollSeconds: number;
  openMode: OpenMode;
  /** Serve boards on the local board server (comments, live status). Off: open the board file directly. */
  boardServer: boolean;
  /** Push new board comments directly into channel-capable MCP clients (e.g. Claude Code). */
  channel: ChannelMode;
  geminiApiKey?: string;
  anthropicApiKey?: string;
  openaiApiKey?: string;
}

function parseRetries(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.min(10, Math.floor(n)) : 3;
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 3000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n < 65536 ? Math.floor(n) : 3000;
}

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): PintasteConfig {
  const sandbox = env.PINTEREST_SANDBOX === "1" || env.PINTEREST_SANDBOX === "true";
  const baseUrl =
    env.PINTEREST_API_BASE_URL?.trim() ||
    (sandbox ? SANDBOX_BASE_URL : PRODUCTION_BASE_URL);

  const homeDir = env.PINTASTE_HOME?.trim()
    ? resolve(env.PINTASTE_HOME.trim())
    : join(homedir(), ".pintaste");

  return {
    accessToken: env.PINTEREST_ACCESS_TOKEN?.trim() || undefined,
    appId: env.PINTEREST_APP_ID?.trim() || undefined,
    appSecret: env.PINTEREST_APP_SECRET?.trim() || undefined,
    redirectUri: env.PINTEREST_REDIRECT_URI?.trim() || undefined,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    maxRetries: parseRetries(env.PINTEREST_MAX_RETRIES),
    publicBaseUrl: env.PUBLIC_BASE_URL?.trim()?.replace(/\/+$/, "") || undefined,
    authSecret: env.MCP_AUTH_SECRET?.trim() || undefined,
    requireAuth: env.REQUIRE_AUTH === "1" || env.REQUIRE_AUTH === "true",
    port: parsePort(env.PORT),
    host: env.PINTASTE_HOST?.trim() || DEFAULT_HTTP_HOST,
    pintasteHome: homeDir,
    ttlSeconds: parseNonNegativeInt(env.PINTASTE_TTL_SECONDS, 60),
    pollSeconds: parseNonNegativeInt(env.PINTASTE_POLL_SECONDS, 0),
    openMode: parseOpenMode(env.PINTASTE_OPEN),
    boardServer: !/^(0|off|false|no)$/i.test(env.PINTASTE_BOARD_SERVER?.trim() ?? ""),
    channel: parseChannelMode(env.PINTASTE_CHANNEL),
    geminiApiKey: env.GEMINI_API_KEY?.trim() || undefined,
    anthropicApiKey: env.ANTHROPIC_API_KEY?.trim() || undefined,
    openaiApiKey: env.OPENAI_API_KEY?.trim() || undefined,
  };
}
