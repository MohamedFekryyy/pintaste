import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type {
  GlobalRegistry,
  ParsedTasteCanvas,
  ProjectBinding,
  RegistryEntry,
  VisualDigest,
} from "../types.js";
import { parseTasteCanvas } from "./canvas.js";

const PROJECT_BINDING_FILE = ".pintaste.json";

export function readGlobalRegistry(pintasteHome: string): GlobalRegistry {
  const path = join(pintasteHome, "registry.json");
  if (!existsSync(path)) {
    return { version: 1, collections: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as GlobalRegistry;
    return {
      version: 1,
      profileSlug: parsed.profileSlug,
      collections: parsed.collections ?? {},
    };
  } catch {
    return { version: 1, collections: {} };
  }
}

export function writeGlobalRegistry(pintasteHome: string, registry: GlobalRegistry): void {
  mkdirSync(pintasteHome, { recursive: true });
  writeFileSync(join(pintasteHome, "registry.json"), JSON.stringify(registry, null, 2));
}

export function registerCollectionGlobally(
  pintasteHome: string,
  entry: RegistryEntry,
  setAsProfile = false,
): GlobalRegistry {
  const reg = readGlobalRegistry(pintasteHome);
  reg.collections[entry.slug] = entry;
  if (setAsProfile || entry.kind === "profile") {
    reg.profileSlug = entry.slug;
  }
  writeGlobalRegistry(pintasteHome, reg);
  return reg;
}

export function readProjectBinding(projectDir: string): ProjectBinding | null {
  const path = join(resolve(projectDir), PROJECT_BINDING_FILE);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as ProjectBinding;
    return {
      version: 1,
      projectCollections: Array.isArray(parsed.projectCollections) ? parsed.projectCollections : [],
      profileSlug: parsed.profileSlug,
    };
  } catch {
    return null;
  }
}

export function upsertProjectBinding(
  projectDir: string,
  bindingItem: ProjectBinding["projectCollections"][number],
  profileSlug?: string,
): ProjectBinding {
  const root = resolve(projectDir);
  const existing = readProjectBinding(root) ?? { version: 1, projectCollections: [] };
  const filtered = existing.projectCollections.filter((c) => c.slug !== bindingItem.slug);
  filtered.unshift(bindingItem);
  const updated: ProjectBinding = {
    version: 1,
    projectCollections: filtered,
    profileSlug: profileSlug ?? existing.profileSlug,
  };
  writeFileSync(join(root, PROJECT_BINDING_FILE), JSON.stringify(updated, null, 2));
  return updated;
}

export interface ResolvedCollectionPaths {
  slug: string;
  tasteDir: string;
  digestPath: string;
  canvasPath: string;
  sheetPath: string;
  scope: "project" | "global" | "local-dir";
}

function makePaths(slug: string, tasteDir: string, scope: ResolvedCollectionPaths["scope"]): ResolvedCollectionPaths {
  return {
    slug,
    tasteDir,
    digestPath: join(tasteDir, "digest.json"),
    canvasPath: join(tasteDir, "index.html"),
    sheetPath: join(tasteDir, "source.jpg"),
    scope,
  };
}

export function resolveCollectionPaths(
  slug: string,
  pintasteHome: string,
  projectDir: string = process.cwd(),
): ResolvedCollectionPaths | null {
  const cwd = resolve(projectDir);

  // 1. Project binding (.pintaste.json)
  const binding = readProjectBinding(cwd);
  const bound = binding?.projectCollections.find((c) => c.slug === slug);
  if (bound && existsSync(bound.tasteDir)) {
    return makePaths(slug, bound.tasteDir, "project");
  }

  // 2. Local <cwd>/taste/<slug>/
  const localTaste = join(cwd, "taste", slug);
  if (existsSync(join(localTaste, "digest.json")) || existsSync(join(localTaste, "index.html"))) {
    return makePaths(slug, localTaste, "project");
  }

  // 3. Direct custom directory <cwd>/<slug>/ (useful when --out <dir> was used)
  const directDir = join(cwd, slug);
  if (existsSync(join(directDir, "digest.json")) || existsSync(join(directDir, "index.html"))) {
    return makePaths(slug, directDir, "local-dir");
  }

  // 4. Global registry (~/.pintaste/registry.json)
  const reg = readGlobalRegistry(pintasteHome);
  const entry = reg.collections[slug];
  if (entry && existsSync(entry.tasteDir)) {
    return makePaths(slug, entry.tasteDir, "global");
  }

  // 5. Global ~/.pintaste/taste/<slug>/
  const globalTaste = join(pintasteHome, "taste", slug);
  if (existsSync(join(globalTaste, "digest.json")) || existsSync(join(globalTaste, "index.html"))) {
    return makePaths(slug, globalTaste, "global");
  }

  return null;
}

export function loadCollectionData(paths: ResolvedCollectionPaths): {
  digest: VisualDigest | null;
  canvas: ParsedTasteCanvas | null;
} {
  let digest: VisualDigest | null = null;
  if (existsSync(paths.digestPath)) {
    try {
      digest = JSON.parse(readFileSync(paths.digestPath, "utf8")) as VisualDigest;
    } catch {
      digest = null;
    }
  }
  const canvas = parseTasteCanvas(paths.canvasPath);
  return { digest, canvas };
}

export function listAllSyncedCollections(
  pintasteHome: string,
  projectDir: string = process.cwd(),
): {
  projectDir: string;
  projectBindings: ProjectBinding["projectCollections"];
  profileSlug?: string;
  collections: Array<{
    slug: string;
    name: string;
    kind: string;
    scope: "project" | "global";
    status: "starter" | "refined";
    tasteDir: string;
    sourceUrl?: string;
    pinCount?: number;
    polarity?: string;
    feels?: string;
  }>;
} {
  const cwd = resolve(projectDir);
  const binding = readProjectBinding(cwd);
  const reg = readGlobalRegistry(pintasteHome);

  const seen = new Map<
    string,
    {
      slug: string;
      name: string;
      kind: string;
      scope: "project" | "global";
      status: "starter" | "refined";
      tasteDir: string;
      sourceUrl?: string;
      pinCount?: number;
      polarity?: string;
      feels?: string;
    }
  >();

  // Scan project taste/ folder
  const localTasteRoot = join(cwd, "taste");
  if (existsSync(localTasteRoot)) {
    for (const dir of readdirSync(localTasteRoot, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const tasteDir = join(localTasteRoot, dir.name);
      const { digest, canvas } = loadCollectionData(makePaths(dir.name, tasteDir, "project"));
      if (!digest && !canvas) continue;
      seen.set(dir.name, {
        slug: dir.name,
        name: digest?.name ?? canvas?.title ?? dir.name,
        kind: digest?.kind ?? "board",
        scope: "project",
        status: canvas?.status ?? "starter",
        tasteDir,
        sourceUrl: digest?.sourceUrl ?? canvas?.source,
        pinCount: digest?.pinCount,
        polarity: digest?.polarity,
        feels: canvas?.feels,
      });
    }
  }

  // Merge explicit project bindings
  for (const bound of binding?.projectCollections ?? []) {
    if (seen.has(bound.slug) || !existsSync(bound.tasteDir)) continue;
    const { digest, canvas } = loadCollectionData(makePaths(bound.slug, bound.tasteDir, "project"));
    seen.set(bound.slug, {
      slug: bound.slug,
      name: digest?.name ?? bound.slug,
      kind: digest?.kind ?? bound.kind,
      scope: "project",
      status: canvas?.status ?? "starter",
      tasteDir: bound.tasteDir,
      sourceUrl: bound.sourceUrl,
      pinCount: digest?.pinCount,
      polarity: digest?.polarity,
      feels: canvas?.feels,
    });
  }

  // Merge global registry
  for (const [slug, entry] of Object.entries(reg.collections)) {
    if (seen.has(slug)) continue;
    const canvas = parseTasteCanvas(join(entry.tasteDir, "index.html"));
    seen.set(slug, {
      slug,
      name: entry.name,
      kind: entry.kind,
      scope: "global",
      status: canvas?.status ?? entry.status,
      tasteDir: entry.tasteDir,
      sourceUrl: entry.sourceUrl,
      pinCount: entry.pinCount,
      polarity: entry.polarity,
      feels: canvas?.feels ?? entry.feels,
    });
  }

  return {
    projectDir: cwd,
    projectBindings: binding?.projectCollections ?? [],
    profileSlug: binding?.profileSlug ?? reg.profileSlug,
    collections: [...seen.values()],
  };
}
