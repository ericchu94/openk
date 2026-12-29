import { createJellyfin } from "./jellyfin";
import { local } from "./local";
import type { SearchResults, Source } from "./types";
import { youtube } from "./youtube";

export function getSources(): Source[] {
  const jellyfin = createJellyfin(process.env.JELLYFIN_URL, process.env.JELLYFIN_API_KEY);
  return [
    local,
    ...(jellyfin ? [jellyfin] : []),
    ...(process.env.OPENK_YOUTUBE === "1" ? [youtube] : []),
  ];
}

export const getSource = (id: string) =>
  getSources().find((source) => source.id === id) ?? null;

export type SourceSearch = {
  source: { id: string; name: string; canDownload: boolean };
  /** Null if the source couldn't be reached. */
  results: SearchResults | null;
};

/** Sources to offer a separate search for. */
export const getOnRequestSources = () =>
  getSources()
    .filter((source) => source.onRequest)
    .map(({ id, name }) => ({ id, name }));

/**
 * Searches one source or, without `only`, every source that isn't just searched on request.
 * One failing doesn't affect the others.
 */
export async function searchAll(query: string, only?: string): Promise<SourceSearch[]> {
  const sources = getSources().filter((source) =>
    only ? source.id === only : !source.onRequest,
  );
  return Promise.all(
    sources.map(async (source) => ({
      source: {
        id: source.id,
        name: source.name,
        canDownload: Boolean(source.download),
      },
      results: await source.search(query).catch((error) => {
        console.error(`Searching ${source.name} failed.`, error);
        return null;
      }),
    })),
  );
}
