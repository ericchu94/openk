import { setTimeout } from "node:timers/promises";
import { cachedJson } from "./files";
import type { Track } from "./library";
import { artistNames, type Lyrics } from "./lyrics";
import { askMusicBrainz } from "./musicbrainz";
import type { Chinese } from "./queue-types";
import { hasKana } from "./romanize";
import { simplify } from "./text";

const CHECK_AGAIN_SECONDS = 30 * 24 * 60 * 60;
/** How many recordings of a song to look at. Not all of them are linked to its lyrics. */
const MAX_RECORDINGS = 3;
/** Lyrics are worth more than knowing this, so don't hold them up for long. */
const MAX_WAIT_MS = 1500;

// On globalThis so every route shares the lookups that are underway.
const store = globalThis as typeof globalThis & {
  openkChinese?: Map<string, Promise<Chinese | null>>;
};
const underway = (store.openkChinese ??= new Map());

type Recording = {
  relations?: { work?: { languages?: string[] } }[];
  releases?: { "text-representation"?: { language?: string | null } | null }[];
};

type Artist = { name: string; aliases?: { name: string }[] };

/**
 * Whether a song in Chinese is sung in Cantonese or Mandarin. Lyrics are usually written the
 * same way in both, so this asks MusicBrainz. Null if it doesn't know, or the song isn't in
 * Chinese. The answer is saved. Throws if MusicBrainz can't be reached.
 */
export async function chineseIn(track: Track, lyrics: Lyrics): Promise<Chinese | null> {
  const text = lyrics.lines.flatMap(({ words }) => words.map(({ text }) => text)).join("");
  if (!/\p{Script=Han}/u.test(text) || hasKana(text)) return null;
  const known = underway.get(track.id);
  if (known) return known;
  const answer = cachedJson(
    "musicbrainz",
    `cantonese or mandarin ${track.artist}/${track.title}`,
    CHECK_AGAIN_SECONDS,
    () => lookUp(track),
  ).finally(() => underway.delete(track.id));
  underway.set(track.id, answer);
  return answer;
}

/** Like chineseIn, but "later" if it fails or takes too long to wait for. */
export function chineseSoon(track: Track, lyrics: Lyrics) {
  const answer = chineseIn(track, lyrics).catch((error) => {
    console.warn(`Couldn't look up the language of ${track.title}.`, error);
    return "later" as const;
  });
  return Promise.race([answer, setTimeout(MAX_WAIT_MS, "later" as const)]);
}

/** Saves each answer, so when MusicBrainz is busy, trying again only asks for the rest. */
const ask = <T,>(path: string, params: Record<string, string>) =>
  cachedJson(
    "musicbrainz",
    `${path}?${new URLSearchParams(params)}`,
    CHECK_AGAIN_SECONDS,
    () => askMusicBrainz<T>(path, params),
  );

async function lookUp({ title, artist }: Track): Promise<Chinese | null> {
  const quote = (text: string) => `"${text.replace(/["\\]/g, "\\$&")}"`;
  const names = artistNames(artist);
  const artists = names.map((name) => `artist:${quote(name)}`).join(" OR ");
  const { recordings = [] } = await ask<{ recordings?: { id: string }[] }>(
    "recording",
    {
      query: `recording:${quote(title)} AND (${artists})`,
      limit: String(MAX_RECORDINGS),
    },
  );
  const releaseLanguages: string[] = [];
  for (const { id } of recordings) {
    const { relations = [], releases = [] } = await ask<Recording>(
      `recording/${id}`,
      { inc: "work-rels releases" },
    );
    const chinese = pick(relations.flatMap(({ work }) => work?.languages ?? []));
    if (chinese) return chinese;
    releaseLanguages.push(
      ...releases.flatMap((release) => release["text-representation"]?.language ?? []),
    );
  }
  // The language of the track list, which is rarely this exact.
  const chinese = pick(releaseLanguages);
  if (chinese) return chinese;

  // Many songs aren't linked to their lyrics. Artists from Hong Kong mostly sing Cantonese.
  const { artists: fromHongKong = [] } = await ask<{ artists?: Artist[] }>(
    "artist",
    { query: `(${artists}) AND country:HK`, limit: "10" },
  );
  const isThem = ({ name, aliases = [] }: Artist) =>
    [name, ...aliases.map((alias) => alias.name)].some((known) =>
      names.some((one) => simplify(one) === simplify(known)),
    );
  return fromHongKong.some(isThem) ? "yue" : null;
}

/** The first that says which Chinese. "zho" is just Chinese. */
const pick = (languages: string[]) =>
  languages.find((language): language is Chinese => {
    return language === "yue" || language === "cmn";
  }) ?? null;
