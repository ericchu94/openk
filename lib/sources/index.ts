import { createJellyfin } from "./jellyfin";
import { local } from "./local";
import type { SearchResults, Source } from "./types";

export function getSources(): Source[] {
  const jellyfin = createJellyfin(
    process.env.JELLYFIN_URL,
    process.env.JELLYFIN_API_KEY,
  );
  return jellyfin ? [local, jellyfin] : [local];
}

export const getSource = (id: string) =>
  getSources().find((source) => source.id === id) ?? null;

export type SourceSearch = {
  source: { id: string; name: string; canDownload: boolean };
  /** Null if the source couldn't be reached. */
  results: SearchResults | null;
};

/** Searches every source at once. One failing doesn't affect the others. */
export async function searchAll(query: string): Promise<SourceSearch[]> {
  return Promise.all(
    getSources().map(async (source) => ({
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
