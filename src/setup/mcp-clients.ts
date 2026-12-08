import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MCP_STDIO_PATH = resolve(__dirname, "../mcp/stdio.js");

/**
 * How an MCP client launches pintaste. Installed copies (npx, global) launch through
 * `npx -y pintaste@latest mcp`, so every client restart picks up the newest release and a cleared
 * npx cache can never leave a config pointing at a missing file. A source checkout launches its
 * own build with `node`, so local changes are what the client runs.
 */
export interface McpLaunchEntry {
  command: string;
  args: string[];
}

export type McpLaunchMode = "auto" | "npx" | "local";

export const NPX_MCP_ENTRY: McpLaunchEntry = { command: "npx", args: ["-y", "pintaste@latest", "mcp"] };

/** True when the path sits inside an installed package (npx cache or a global install). */
export function isInstalledPackagePath(path: string): boolean {
  return /[\\/]node_modules[\\/]pintaste[\\/]/.test(path);
}

/** Picks the launch entry: npx for installed copies, node for a source checkout. */
export function resolveMcpLaunch(
  options: { stdioScriptPath?: string; launch?: McpLaunchMode } = {},
): McpLaunchEntry {
  const stdioScript = resolve(options.stdioScriptPath ?? DEFAULT_MCP_STDIO_PATH);
  const mode = options.launch ?? "auto";
  const useNpx = mode === "npx" || (mode === "auto" && isInstalledPackagePath(stdioScript));
  return useNpx ? { command: NPX_MCP_ENTRY.command, args: [...NPX_MCP_ENTRY.args] } : { command: "node", args: [stdioScript] };
}

/** An npx entry setup wrote itself (or the README form), as opposed to one pinned on purpose. */
function isOwnNpxEntry(entry: Record<string, unknown>): boolean {
  if (entry.command !== "npx" || !Array.isArray(entry.args)) return false;
  const args = entry.args.filter((a): a is string => typeof a === "string");
  return args.includes("mcp") && args.some((a) => a === "pintaste" || a === "pintaste@latest");
}

export type McpClientId = "claude-desktop" | "cursor" | "windsurf" | "antigravity";

export interface McpClientInfo {
  id: McpClientId;
  label: string;
  configPath: string;
  dirExists: boolean;
  configExists: boolean;
}

export interface ConfigureMcpClientResult {
  clientId: McpClientId;
  label: string;
  configPath: string;
  status: "created" | "updated" | "unchanged" | "skipped" | "error";
  error?: string;
}

function getClientDefinitions(
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
): Array<{ id: McpClientId; label: string; configPath: string }> {
  const claudeDesktopPath =
    platform === "darwin"
      ? join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json")
      : platform === "win32"
        ? join(process.env.APPDATA ?? join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json")
        : join(home, ".config", "Claude", "claude_desktop_config.json");

  return [
    { id: "claude-desktop", label: "Claude Desktop", configPath: claudeDesktopPath },
    { id: "cursor", label: "Cursor", configPath: join(home, ".cursor", "mcp.json") },
    {
      id: "windsurf",
      label: "Windsurf",
      configPath: join(home, ".codeium", "windsurf", "mcp_config.json"),
    },
    {
      id: "antigravity",
      label: "Antigravity",
      configPath: join(home, ".gemini", "antigravity", "mcp_config.json"),
    },
  ];
}

export function detectMcpClients(
  homeDir: string = homedir(),
  platform: NodeJS.Platform = process.platform,
): McpClientInfo[] {
  return getClientDefinitions(homeDir, platform).map((def) => ({
    id: def.id,
    label: def.label,
    configPath: def.configPath,
    dirExists: existsSync(dirname(def.configPath)),
    configExists: existsSync(def.configPath),
  }));
}

export function configureMcpClient(
  clientId: McpClientId,
  options: {
    stdioScriptPath?: string;
    /** "auto" (default): npx for installed copies, node for a source checkout. */
    launch?: McpLaunchMode;
    homeDir?: string;
    platform?: NodeJS.Platform;
    dryRun?: boolean;
  } = {},
): ConfigureMcpClientResult {
  const home = options.homeDir ?? homedir();
  const def = getClientDefinitions(home, options.platform ?? process.platform).find(
    (c) => c.id === clientId,
  );
  if (!def) {
    throw new Error(`Unknown MCP client id: ${clientId}`);
  }

  const desiredEntry = resolveMcpLaunch(options);

  let root: Record<string, unknown> = {};
  const existed = existsSync(def.configPath);
  if (existed) {
    const raw = readFileSync(def.configPath, "utf8").trim();
    if (raw.length > 0) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Invalid JSON in ${def.configPath}: ${msg}`);
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`Existing MCP config at ${def.configPath} is not a JSON object.`);
      }
      root = parsed as Record<string, unknown>;
    }
  }

  const servers =
    root.mcpServers && typeof root.mcpServers === "object" && !Array.isArray(root.mcpServers)
      ? { ...(root.mcpServers as Record<string, unknown>) }
      : {};

  const current = servers.pintaste as Record<string, unknown> | undefined;
  if (current && typeof current === "object" && !Array.isArray(current)) {
    if ("url" in current || "serverUrl" in current) {
      return {
        clientId: def.id,
        label: def.label,
        configPath: def.configPath,
        status: "skipped",
      };
    }
    if (
      typeof current.command === "string" &&
      current.command !== "node" &&
      current.command !== "pintaste-mcp" &&
      !isOwnNpxEntry(current)
    ) {
      return {
        clientId: def.id,
        label: def.label,
        configPath: def.configPath,
        status: "skipped",
      };
    }
    if (
      current.command === desiredEntry.command &&
      Array.isArray(current.args) &&
      current.args.length === desiredEntry.args.length &&
      current.args.every((arg, i) => arg === desiredEntry.args[i])
    ) {
      return {
        clientId: def.id,
        label: def.label,
        configPath: def.configPath,
        status: "unchanged",
      };
    }
    servers.pintaste = {
      ...current,
      command: desiredEntry.command,
      args: desiredEntry.args,
    };
  } else {
    servers.pintaste = desiredEntry;
  }

  const updatedRoot = { ...root, mcpServers: servers };

  if (!options.dryRun) {
    mkdirSync(dirname(def.configPath), { recursive: true });
    writeFileSync(def.configPath, JSON.stringify(updatedRoot, null, 2) + "\n", "utf8");
  }

  return {
    clientId: def.id,
    label: def.label,
    configPath: def.configPath,
    status: existed ? "updated" : "created",
  };
}

export function getClaudeCodeSnippet(
  stdioScriptPath: string = DEFAULT_MCP_STDIO_PATH,
  launch: McpLaunchMode = "auto",
): string {
  const entry = resolveMcpLaunch({ stdioScriptPath, launch });
  if (entry.command === "npx") return `claude mcp add pintaste -- ${entry.command} ${entry.args.join(" ")}`;
  return `claude mcp add pintaste -- node "${entry.args[0]}"`;
}
