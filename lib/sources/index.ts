import { createJellyfin } from "./jellyfin";
import { local } from "./local";
import type { Source } from "./types";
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

/** Sources to offer a separate search for. */
export const getOnRequestSources = () =>
  getSources()
    .filter((source) => source.onRequest)
    .map(({ id, name }) => ({ id, name }));
