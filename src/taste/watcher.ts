import type { PintasteConfig } from "../config.js";
import type { FetchImpl, LiveSyncStatus, VisualDigest } from "../types.js";
import { ensureFreshCollection } from "./live.js";
import { listAllSyncedCollections } from "./store.js";

interface WatcherUpdateEvent {
  slug: string;
  tasteDir: string;
  liveStatus: LiveSyncStatus;
  digest: VisualDigest | null;
}

export interface CollectionWatcherOptions {
  config: PintasteConfig;
  projectDir?: string;
  slugs?: string[];
  intervalSeconds: number;
  accessToken?: string;
  fetchImpl?: FetchImpl;
  preloadedBuffers?: Map<string, Buffer>;
  onUpdate?: (event: WatcherUpdateEvent) => void | Promise<void>;
  onError?: (slug: string, error: unknown) => void;
}

export interface CollectionWatcherHandle {
  stop: () => void;
  tickNow: () => Promise<void>;
}

export function startCollectionWatcher(options: CollectionWatcherOptions): CollectionWatcherHandle {
  const intervalMs = Math.max(5, options.intervalSeconds) * 1000;
  let inFlight = false;
  let stopped = false;

  async function tickNow(): Promise<void> {
    if (inFlight || stopped) return;
    inFlight = true;
    try {
      const targets =
        options.slugs && options.slugs.length > 0
          ? options.slugs
          : (() => {
              const listing = listAllSyncedCollections(
                options.config.pintasteHome,
                options.projectDir,
              );
              const projectSlugs = listing.projectBindings.map((b) => b.slug);
              if (listing.profileSlug && !projectSlugs.includes(listing.profileSlug)) {
                projectSlugs.push(listing.profileSlug);
              }
              return projectSlugs.length > 0
                ? projectSlugs
                : listing.collections.map((c) => c.slug);
            })();

      for (const slug of targets) {
        if (stopped) break;
        try {
          const result = await ensureFreshCollection(slug, {
            config: options.config,
            projectDir: options.projectDir,
            refresh: "force",
            accessToken: options.accessToken,
            fetchImpl: options.fetchImpl,
            preloadedBuffers: options.preloadedBuffers,
          });
          if (stopped) break;
          if (result.liveStatus.changed && options.onUpdate) {
            await options.onUpdate({
              slug: result.slug,
              tasteDir: result.paths.tasteDir,
              liveStatus: result.liveStatus,
              digest: result.digest,
            });
          }
        } catch (err) {
          options.onError?.(slug, err);
        }
      }
    } finally {
      inFlight = false;
    }
  }

  const timer = setInterval(() => {
    void tickNow();
  }, intervalMs);
  timer.unref?.();

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
    tickNow,
  };
}
