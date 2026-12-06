import type { PintasteConfig } from "../config.js";
import type { FetchImpl, NormalizedCollection } from "../types.js";
import { fetchPublicPinterestCollection } from "./public-client.js";
import { resolvePinterestInput, toSafeSlug } from "./url.js";
import { PinterestV5Client } from "./v5-client.js";

export interface FetchSourceOptions {
  slug?: string;
  limit?: number;
  useV5?: boolean;
  accessToken?: string;
  config: PintasteConfig;
  fetchImpl?: FetchImpl;
}

export async function fetchPinterestSource(
  input: string,
  options: FetchSourceOptions,
): Promise<NormalizedCollection> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const target = await resolvePinterestInput(input, fetchImpl);
  const token = options.accessToken ?? options.config.accessToken;
  const v5 = new PinterestV5Client({
    accessToken: token,
    baseUrl: options.config.baseUrl,
    maxRetries: options.config.maxRetries,
    fetchImpl,
  });

  if (target.kind === "v5-board") {
    return v5.fetchBoardAsCollection(target.boardId, {
      slug: options.slug,
      limit: options.limit,
    });
  }

  if (options.useV5 && v5.hasToken()) {
    const boards = await v5.listBoards({ page_size: 100, privacy: "PUBLIC_AND_SECRET" });
    if (target.kind === "board" || target.kind === "section") {
      const wanted = toSafeSlug(target.boardSlug);
      const matched = (boards.items ?? []).find((b) => toSafeSlug(b.name) === wanted);
      if (matched) {
        if (target.kind === "board") {
          return v5.fetchBoardAsCollection(matched.id, {
            slug: options.slug ?? wanted,
            limit: options.limit,
          });
        }
        const sections = await v5.listBoardSections(matched.id, { page_size: 100 });
        const wantedSection = toSafeSlug(target.sectionSlug);
        const sec = (sections.items ?? []).find((s) => toSafeSlug(s.name) === wantedSection);
        if (sec) {
          const pinsResp = await v5.listSectionPins(matched.id, sec.id, {
            page_size: Math.min(250, options.limit ?? 25),
          });
          const collection = await v5.fetchBoardAsCollection(matched.id, {
            slug: options.slug ?? `${wanted}-${wantedSection}`,
            limit: 1,
          });
          const { normalizeV5Pin } = await import("./v5-client.js");
          const secPins = (pinsResp.items ?? [])
            .map((p) => normalizeV5Pin(p))
            .filter((p): p is NonNullable<typeof p> => p !== null);
          return {
            ...collection,
            kind: "section",
            sectionSlug: target.sectionSlug,
            name: `${matched.name} · ${sec.name}`,
            pinCount: secPins.length,
            pins: secPins,
          };
        }
      }
    }
  }

  try {
    return await fetchPublicPinterestCollection(target, {
      fetchImpl,
      slug: options.slug,
    });
  } catch (publicErr) {
    if (v5.hasToken() && (target.kind === "board" || target.kind === "section")) {
      const boards = await v5.listBoards({ page_size: 100, privacy: "PUBLIC_AND_SECRET" });
      const wanted = toSafeSlug(target.boardSlug);
      const matched = (boards.items ?? []).find((b) => toSafeSlug(b.name) === wanted);
      if (matched) {
        return v5.fetchBoardAsCollection(matched.id, {
          slug: options.slug ?? wanted,
          limit: options.limit,
        });
      }
    }
    throw publicErr;
  }
}
