import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import type {
  GlobalRegistry,
  ParsedTasteCanvas,
  ProjectBinding,
  ProjectCollectionBinding,
  RegistryEntry,
  VisualDigest,
} from "../types.js";
import { parseTasteCanvas } from "./canvas.js";

const PROJECT_BINDING_FILE = ".pintaste.json";
const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/i;

export function isSafeCollectionSlug(slug: string): boolean {
  return (
    typeof slug === "string" &&
    SAFE_SLUG_RE.test(slug) &&
    !slug.includes("..") &&
    !slug.includes("/") &&
    !slug.includes("\\")
  );
}

function isWithinRoot(candidatePath: string, rootPath: string): boolean {
  const resolvedCandidate = resolve(candidatePath);
  const resolvedRoot = resolve(rootPath);
  return resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(resolvedRoot + sep);
}

export function writeJsonAtomic(filePath: string, data: unknown, mode?: number): void {
  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), mode !== undefined ? { encoding: "utf8", mode } : "utf8");
  renameSync(tmpPath, absPath);
}

function sleepSync(ms: number): void {
  const sab = new SharedArrayBuffer(4);
  const view = new Int32Array(sab);
  Atomics.wait(view, 0, 0, ms);
}

export function withFileLock<T>(targetFilePath: string, fn: () => T): T {
  const absTarget = resolve(targetFilePath);
  mkdirSync(dirname(absTarget), { recursive: true });
  const lockDir = `${absTarget}.lock`;
  const deadline = Date.now() + 3000;
  let acquired = false;

  while (Date.now() < deadline) {
    try {
      mkdirSync(lockDir);
      acquired = true;
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw err;
      try {
        const st = statSync(lockDir);
        if (Date.now() - st.mtimeMs > 15_000) {
          rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        // lock released by another worker
      }
      sleepSync(12);
    }
  }

  try {
    return fn();
  } finally {
    if (acquired) {
      try {
        rmSync(lockDir, { recursive: true, force: true });
      } catch {
        // ignore lock cleanup failure
      }
    }
  }
}

function isValidRegistryEntry(entry: unknown): entry is RegistryEntry {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
  const e = entry as Record<string, unknown>;
  return (
    typeof e.slug === "string" &&
    isSafeCollectionSlug(e.slug) &&
    typeof e.tasteDir === "string" &&
    e.tasteDir.length > 0
  );
}

function isValidProjectBindingItem(item: unknown): item is ProjectCollectionBinding {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const b = item as Record<string, unknown>;
  return (
    typeof b.slug === "string" &&
    isSafeCollectionSlug(b.slug) &&
    typeof b.tasteDir === "string" &&
    b.tasteDir.length > 0
  );
}

export function readGlobalRegistry(pintasteHome: string): GlobalRegistry {
  const path = join(pintasteHome, "registry.json");
  if (!existsSync(path)) {
    return { version: 1, collections: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { version: 1, collections: {} };
    }
    const rawCols =
      parsed.collections && typeof parsed.collections === "object" && !Array.isArray(parsed.collections)
        ? (parsed.collections as Record<string, unknown>)
        : {};
    const collections: Record<string, RegistryEntry> = {};
    for (const [k, v] of Object.entries(rawCols)) {
      if (isSafeCollectionSlug(k) && isValidRegistryEntry(v)) {
        collections[k] = v;
      }
    }
    return {
      version: 1,
      profileSlug:
        typeof parsed.profileSlug === "string" && isSafeCollectionSlug(parsed.profileSlug)
          ? parsed.profileSlug
          : undefined,
      collections,
    };
  } catch {
    return { version: 1, collections: {} };
  }
}

export function writeGlobalRegistry(pintasteHome: string, registry: GlobalRegistry): void {
  writeJsonAtomic(join(pintasteHome, "registry.json"), registry);
}

export function registerCollectionGlobally(
  pintasteHome: string,
  entry: RegistryEntry,
  setAsProfile = false,
): GlobalRegistry {
  const regPath = join(pintasteHome, "registry.json");
  return withFileLock(regPath, () => {
    const reg = readGlobalRegistry(pintasteHome);
    if (isSafeCollectionSlug(entry.slug)) {
      reg.collections[entry.slug] = entry;
      if (setAsProfile || entry.kind === "profile") {
        reg.profileSlug = entry.slug;
      }
      writeGlobalRegistry(pintasteHome, reg);
    }
    return reg;
  });
}

export function readProjectBinding(projectDir: string): ProjectBinding | null {
  const path = join(resolve(projectDir), PROJECT_BINDING_FILE);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const rawCols = Array.isArray(parsed.projectCollections) ? parsed.projectCollections : [];
    const projectCollections = rawCols.filter(isValidProjectBindingItem);
    return {
      version: 1,
      projectCollections,
      profileSlug:
        typeof parsed.profileSlug === "string" && isSafeCollectionSlug(parsed.profileSlug)
          ? parsed.profileSlug
          : undefined,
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
  const bindingPath = join(root, PROJECT_BINDING_FILE);
  return withFileLock(bindingPath, () => {
    const existing = readProjectBinding(root) ?? { version: 1, projectCollections: [] };
    const filtered = existing.projectCollections.filter((c) => c.slug !== bindingItem.slug);
    filtered.unshift(bindingItem);
    const updated: ProjectBinding = {
      version: 1,
      projectCollections: filtered,
      profileSlug: profileSlug ?? existing.profileSlug,
    };
    writeJsonAtomic(bindingPath, updated);
    return updated;
  });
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
  if (!isSafeCollectionSlug(slug)) {
    return null;
  }

  const cwd = resolve(projectDir);
  const resolvedHome = resolve(pintasteHome);

  // 1. Project binding (.pintaste.json)
  const binding = readProjectBinding(cwd);
  const bound = binding?.projectCollections.find((c) => c.slug === slug);
  if (bound && existsSync(bound.tasteDir)) {
    return makePaths(slug, resolve(bound.tasteDir), "project");
  }

  // 2. Local <cwd>/taste/<slug>/
  const projectTasteRoot = join(cwd, "taste");
  const localTaste = join(projectTasteRoot, slug);
  if (
    isWithinRoot(localTaste, projectTasteRoot) &&
    (existsSync(join(localTaste, "digest.json")) || existsSync(join(localTaste, "index.html")))
  ) {
    return makePaths(slug, localTaste, "project");
  }

  // 3. Direct custom directory <cwd>/<slug>/ (only valid pintaste dirs with digest.json)
  const directDir = join(cwd, slug);
  if (isWithinRoot(directDir, cwd) && existsSync(join(directDir, "digest.json"))) {
    return makePaths(slug, directDir, "local-dir");
  }

  // 4. Global registry (~/.pintaste/registry.json)
  const reg = readGlobalRegistry(resolvedHome);
  const entry = reg.collections[slug];
  if (entry && existsSync(entry.tasteDir)) {
    return makePaths(slug, resolve(entry.tasteDir), "global");
  }

  // 5. Global ~/.pintaste/taste/<slug>/
  const globalTasteRoot = join(resolvedHome, "taste");
  const globalTaste = join(globalTasteRoot, slug);
  if (
    isWithinRoot(globalTaste, globalTasteRoot) &&
    (existsSync(join(globalTaste, "digest.json")) || existsSync(join(globalTaste, "index.html")))
  ) {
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
