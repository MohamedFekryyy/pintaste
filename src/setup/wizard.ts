import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import type { PintasteConfig } from "../config.js";
import { isPinterestInput, resolvePinterestInput } from "../pinterest/url.js";
import { installPintasteSkill } from "../skill/install.js";
import type { CanvasOpenPolicy, CanvasOpenResult } from "../taste/open.js";
import { syncPinterestSource } from "../taste/sync.js";
import {
  DEFAULT_MCP_STDIO_PATH,
  configureMcpClient,
  detectMcpClients,
  getClaudeCodeSnippet,
  type ConfigureMcpClientResult,
} from "./mcp-clients.js";

export interface SetupWizardOptions {
  config: PintasteConfig;
  projectDir?: string;
  initialUrl?: string;
  scope?: "project" | "global";
  configureMcp?: boolean;
  yes?: boolean;
  interactive?: boolean;
  /** Open a canvas the setup sync creates, per the policy. */
  open?: CanvasOpenPolicy;
}

export interface SetupWizardResult {
  synced?: {
    slug: string;
    kind: "profile" | "board" | "section";
    canvasPath: string;
    sheetPath: string;
    boundProject: boolean;
    canvasOpen: CanvasOpenResult;
  };
  skillInstalled: {
    targetDir: string;
    filesInstalled: string[];
    agentsMdUpdated?: string;
    agentsMdSkipped?: boolean;
  };
  mcpConfigured: ConfigureMcpClientResult[];
  claudeCodeCommand: string;
}

export function isProjectDirectory(dir: string): boolean {
  const root = resolve(dir);
  return (
    existsSync(join(root, ".git")) ||
    existsSync(join(root, "package.json")) ||
    existsSync(join(root, ".pintaste.json"))
  );
}

export async function runSetupWizard(options: SetupWizardOptions): Promise<SetupWizardResult> {
  const projectDir = resolve(options.projectDir ?? process.cwd());
  const useInteractive = Boolean(
    options.interactive && !options.yes && process.stdin.isTTY && process.stdout.isTTY,
  );

  let sourceUrl = options.initialUrl?.trim();
  let scope: "project" | "global" = options.scope ?? "global";
  let shouldConfigureMcp = Boolean(options.configureMcp);

  const detected = detectMcpClients().filter((c) => c.dirExists || c.configExists);

  if (useInteractive) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      console.log("pintaste setup — 3 quick steps to connect Pinterest taste to any agent\n");
      if (!sourceUrl) {
        const answer = await rl.question(
          "1. Pinterest profile or board URL (or press Enter to skip for now): ",
        );
        sourceUrl = answer.trim() || undefined;
      }
      if (!options.scope) {
        const scopeAns = await rl.question(
          "2. Install portable SKILL.md globally for all repos or project-only? [G/p]: ",
        );
        if (scopeAns.trim().toLowerCase().startsWith("p")) scope = "project";
      }
      if (options.configureMcp === undefined) {
        const names = detected.length
          ? detected.map((d) => d.label).join(", ")
          : "none detected";
        const mcpAns = await rl.question(
          `3. Auto-configure pintaste MCP in detected clients (${names})? [Y/n]: `,
        );
        shouldConfigureMcp = !mcpAns.trim().toLowerCase().startsWith("n");
      }
    } finally {
      rl.close();
    }
  } else if (options.yes && options.configureMcp === undefined) {
    shouldConfigureMcp = detected.length > 0;
  }

  let synced: SetupWizardResult["synced"];
  if (sourceUrl) {
    if (!isPinterestInput(sourceUrl)) {
      throw new Error(`Invalid Pinterest URL or handle: "${sourceUrl}"`);
    }
    const parsed = await resolvePinterestInput(sourceUrl);
    const bindProject =
      parsed.kind !== "profile" && isProjectDirectory(projectDir);
    const res = await syncPinterestSource(sourceUrl, {
      config: options.config,
      projectDir,
      bindProject,
      open: options.open,
    });
    synced = {
      slug: res.slug,
      kind: res.digest.kind,
      canvasPath: res.canvasPath,
      sheetPath: res.sheetPath,
      boundProject: bindProject,
      canvasOpen: res.canvasOpen,
    };
  }

  const skillInstalled = installPintasteSkill({
    scope,
    projectDir,
    updateAgentsMd: scope === "project" && isProjectDirectory(projectDir),
  });

  const mcpConfigured: ConfigureMcpClientResult[] = [];
  if (shouldConfigureMcp) {
    for (const client of detected) {
      try {
        mcpConfigured.push(
          configureMcpClient(client.id, { stdioScriptPath: DEFAULT_MCP_STDIO_PATH }),
        );
      } catch (err) {
        mcpConfigured.push({
          clientId: client.id,
          label: client.label,
          configPath: client.configPath,
          status: "error",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return {
    synced,
    skillInstalled,
    mcpConfigured,
    claudeCodeCommand: getClaudeCodeSnippet(DEFAULT_MCP_STDIO_PATH),
  };
}
