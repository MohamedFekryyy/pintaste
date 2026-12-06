import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const BUNDLED_SKILL_DIR = resolve(__dirname, "../../skills/pintaste");
const BUNDLED_ASSETS_DIR = resolve(__dirname, "../../assets/extract-taste");

export interface InstallSkillOptions {
  scope: "project" | "global";
  projectDir?: string;
  homeDir?: string;
  updateAgentsMd?: boolean;
}

export interface InstallSkillResult {
  targetDir: string;
  filesInstalled: string[];
  agentsMdUpdated?: string;
  agentsMdSkipped?: boolean;
}

export function installPintasteSkill(options: InstallSkillOptions): InstallSkillResult {
  const baseDir =
    options.scope === "global"
      ? join(options.homeDir ?? homedir(), ".agents", "skills", "pintaste")
      : join(resolve(options.projectDir ?? process.cwd()), ".agents", "skills", "pintaste");

  mkdirSync(baseDir, { recursive: true });
  const filesInstalled: string[] = [];

  const skillSrc = join(BUNDLED_SKILL_DIR, "SKILL.md");
  const skillDest = join(baseDir, "SKILL.md");
  copyFileSync(skillSrc, skillDest);
  filesInstalled.push(skillDest);

  const canvasFiles = ["canvas.js", "index.template.html", "measure.mjs"];
  const refsDir = join(baseDir, "extract-taste");
  mkdirSync(refsDir, { recursive: true });
  for (const file of canvasFiles) {
    const src = join(BUNDLED_ASSETS_DIR, file);
    if (existsSync(src)) {
      const dest = join(refsDir, file);
      copyFileSync(src, dest);
      filesInstalled.push(dest);
    }
  }

  let agentsMdUpdated: string | undefined;
  let agentsMdSkipped = false;
  if (options.updateAgentsMd) {
    const root = resolve(options.projectDir ?? process.cwd());
    const agentsPath = join(root, "AGENTS.md");
    const snippet =
      "\n## Design Taste\nBefore UI or visual work, check `.pintaste.json` (or run `pintaste list`) and read the active canvas in `taste/<slug>/index.html`: its `:root` values, header rules, and element pieces.\n";

    if (existsSync(agentsPath)) {
      const existing = readFileSync(agentsPath, "utf8");
      if (!existing.includes("## Design Taste") && !existing.includes("taste/<slug>/index.html")) {
        writeFileSync(agentsPath, existing.trimEnd() + "\n" + snippet, "utf8");
        agentsMdUpdated = agentsPath;
      } else {
        agentsMdSkipped = true;
      }
    } else {
      writeFileSync(agentsPath, "# Project Agent Instructions\n" + snippet, "utf8");
      agentsMdUpdated = agentsPath;
    }
  }

  return {
    targetDir: baseDir,
    filesInstalled,
    agentsMdUpdated,
    ...(agentsMdSkipped ? { agentsMdSkipped } : {}),
  };
}
