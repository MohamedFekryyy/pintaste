import { spawn } from "node:child_process";

/** When a canvas should be opened in the user's browser after a sync. */
export type OpenMode = "auto" | "always" | "never";

export interface CanvasOpenPolicy {
  mode: OpenMode;
  /** True when the caller cannot reach the user's desktop (remote Streamable HTTP transport). */
  remote?: boolean;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  spawnImpl?: typeof spawn;
}

export interface CanvasOpenResult {
  opened: boolean;
  reason: string;
}

export function parseOpenMode(raw: string | undefined): OpenMode {
  const value = raw?.trim().toLowerCase();
  if (value === "always" || value === "never") return value;
  return "auto";
}

export function canvasOpenCommand(
  canvasPath: string,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  if (platform === "darwin") return { command: "open", args: [canvasPath] };
  // explorer.exe hands the file to its default handler without going through cmd.exe parsing.
  if (platform === "win32") return { command: "explorer.exe", args: [canvasPath] };
  return { command: "xdg-open", args: [canvasPath] };
}

/**
 * Decide whether to open a canvas. `auto` opens only a canvas that was just created, and only
 * where a desktop browser is reachable; `always` opens every time; `never` opens nothing.
 */
export function decideCanvasOpen(created: boolean, policy: CanvasOpenPolicy): CanvasOpenResult {
  const env = policy.env ?? process.env;
  const platform = policy.platform ?? process.platform;

  if (policy.mode === "never") return { opened: false, reason: "auto-open is turned off" };
  if (policy.mode === "always") return { opened: true, reason: "opened in the default browser" };

  if (!created) return { opened: false, reason: "canvas already existed" };
  if (policy.remote) {
    return { opened: false, reason: "remote HTTP server cannot reach the user's desktop" };
  }
  if (env.CI) return { opened: false, reason: "running in CI" };
  if (env.NODE_TEST_CONTEXT) return { opened: false, reason: "running under the test runner" };
  if (env.SSH_CONNECTION || env.SSH_TTY) return { opened: false, reason: "running over SSH" };
  if (platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return { opened: false, reason: "no graphical display available" };
  }
  return { opened: true, reason: "opened in the default browser" };
}

/** Open a canvas in the default browser when the policy allows it. Never throws. */
export function openCanvasIfWanted(
  canvasPath: string,
  created: boolean,
  policy: CanvasOpenPolicy | undefined,
): CanvasOpenResult {
  if (!policy) return { opened: false, reason: "not requested" };
  const decision = decideCanvasOpen(created, policy);
  if (!decision.opened) return decision;

  const { command, args } = canvasOpenCommand(canvasPath, policy.platform);
  try {
    const child = (policy.spawnImpl ?? spawn)(command, args, { stdio: "ignore", detached: true });
    child.on("error", () => {
      // No opener on this machine; the caller still returns the canvas path.
    });
    child.unref();
    return decision;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { opened: false, reason: `could not start ${command}: ${detail}` };
  }
}
