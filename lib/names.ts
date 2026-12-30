import { headers } from "next/headers";
import { musicChanged } from "./changes";
import { DATA, inDir, readJson, writeJson } from "./files";
import type { SourceAlbum, SourceArtist } from "./sources/types";
import { simplify } from "./text";

// Songs often have names in several languages. We store and look things up by the original
// name, and only pick another one when showing it.

/** Another name for something. `locale` is null if MusicBrainz doesn't say. */
type Alias = { name: string; locale: string | null; primary: boolean };

type Saved = {
  /** When each MusicBrainz release was last looked up. */
  releases: Record<string, number>;
  names: Record<string, Alias[]>;
};

const FILE = inDir(DATA, "cache", "musicbrainz", "names.json");
const CHECK_AGAIN_MS = 30 * 24 * 60 * 60_000;
/** MusicBrainz allows one request a second. */
const REQUEST_GAP_MS = 1200;

const songKey = (album: string | null, title: string) =>
  `song ${simplify(album ?? "")}/${simplify(title)}`;
const albumKey = (title: string) => `album ${simplify(title)}`;
const artistKey = (name: string) => `artist ${simplify(name)}`;

// On globalThis so every route shares one copy.
const store = globalThis as typeof globalThis & {
  openkNames?: Promise<Saved>;
  openkNamesBusy?: boolean;
};

const load = () =>
  (store.openkNames ??= readJson<Saved>(FILE).then(
    (saved) => saved ?? { releases: {}, names: {} },
  ));

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Looks up albums' other names in the background, and reloads open pages when done. */
export async function learnNames(albums: { release: string; title: string }[]) {
  const saved = await load();
  const isDue = ({ release }: { release: string }) =>
    Date.now() - (saved.releases[release] ?? 0) > CHECK_AGAIN_MS;
  if (store.openkNamesBusy || !albums.some(isDue)) return;

  store.openkNamesBusy = true;
  try {
    let learned = 0;
    for (const album of albums.filter(isDue)) {
      try {
        Object.assign(saved.names, await lookUp(album));
      } catch (error) {
        console.warn(`Couldn't look up other names for ${album.title}.`, error);
        // Try again in a day instead of a month.
        saved.releases[album.release] = Date.now() - CHECK_AGAIN_MS + 24 * 60 * 60_000;
        continue;
      }
      saved.releases[album.release] = Date.now();
      if (++learned % 10 === 0) {
        await writeJson(FILE, saved);
        musicChanged();
      }
    }
    await writeJson(FILE, saved);
    musicChanged();
  } finally {
    store.openkNamesBusy = false;
  }
}

type MbAlias = { name: string; locale: string | null; primary: boolean | null };
type MbArtistCredit = { name: string; artist: { name: string; aliases?: MbAlias[] } };
type MbRelease = {
  title: string;
  aliases?: MbAlias[];
  "artist-credit"?: MbArtistCredit[];
  "release-group"?: { title: string; aliases?: MbAlias[] };
  media?: {
    tracks?: {
      title: string;
      "artist-credit"?: MbArtistCredit[];
      recording: { title: string; aliases?: MbAlias[] };
    }[];
  }[];
};

async function lookUp({ release, title }: { release: string; title: string }) {
  const found = await fetchRelease(release);
  const names: Saved["names"] = {};
  const add = (key: string, aliases: MbAlias[] = [], ...others: string[]) => {
    const all = [
      ...aliases.map(({ name, locale, primary }) => ({
        name,
        locale,
        primary: Boolean(primary),
      })),
      ...others.map((name) => ({ name, locale: null, primary: false })),
    ];
    if (all.length > 0) names[key] = all;
  };
  const addArtists = (credits: MbArtistCredit[] = []) => {
    for (const { name, artist } of credits) {
      add(artistKey(name), artist.aliases, artist.name);
      add(artistKey(artist.name), artist.aliases, name);
    }
  };

  const group = found["release-group"];
  add(
    albumKey(title),
    [...(found.aliases ?? []), ...(group?.aliases ?? [])],
    found.title,
    ...(group ? [group.title] : []),
  );
  addArtists(found["artist-credit"]);
  for (const track of (found.media ?? []).flatMap((medium) => medium.tracks ?? [])) {
    add(songKey(title, track.title), track.recording.aliases, track.recording.title);
    addArtists(track["artist-credit"]);
  }
  return names;
}

async function fetchRelease(id: string): Promise<MbRelease> {
  const include = "recordings+artist-credits+release-groups+aliases";
  const url = `https://musicbrainz.org/ws/2/release/${encodeURIComponent(id)}?inc=${include}&fmt=json`;
  for (let attempt = 1; ; attempt++) {
    await wait(REQUEST_GAP_MS * attempt);
    const res = await fetch(url, {
      headers: { "User-Agent": "karaoke-player/0.1" },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return res.json();
    // 503 means we're going too fast.
    if (res.status !== 503 || attempt === 5) {
      throw new Error(`MusicBrainz returned ${res.status}`);
    }
  }
}

const HANGUL = /\p{Script=Hangul}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAN = /\p{Script=Han}/u;
const EAST_ASIAN =
  /[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** Whether text is written the way a language is, so romanized Korean isn't Korean. */
function isWrittenIn(language: string, text: string) {
  if (language === "ko") return HANGUL.test(text);
  if (language === "ja") return KANA.test(text) || (HAN.test(text) && !HANGUL.test(text));
  if (language === "zh") return HAN.test(text) && !KANA.test(text) && !HANGUL.test(text);
  return !EAST_ASIAN.test(text);
}

const VERSION =
  /\b(ver|version|remix|mix|inst|instrumental|feat|ft|with|live|solo|edit|remaster|remastered|demo|acoustic|prod|from)\b/i;

/** Splits titles that hold two names, such as "해야 (HEYA)", keeping notes like "(remix)". */
function splitTitle(title: string): string[] {
  const [, first, second, rest = ""] =
    title.match(/^([^()]+?)\s*\(([^()]+)\)(\s*\(.*\))?$/) ?? [];
  if (!first || !second || VERSION.test(second)) return [];
  const isPair =
    EAST_ASIAN.test(first) !== EAST_ASIAN.test(second) &&
    /\p{Script=Latin}/u.test(EAST_ASIAN.test(first) ? second : first) &&
    !(EAST_ASIAN.test(first) && /\p{Script=Latin}/u.test(first));
  return isPair ? [first + rest, second + rest] : [];
}

/** MusicBrainz's preferred name for a language, or its only one. The rest are nicknames. */
function aliasFor(tag: string, aliases: Alias[]): string | null {
  const [language] = tag.split("-");
  const all = aliases.filter(({ locale }) => locale?.split("_")[0] === language);
  const preferred = all.filter((alias) => alias.primary);
  if (preferred.length === 0) return all.length === 1 ? all[0].name : null;
  // Chinese can have a name in each script.
  const script = /^zh-(tw|hk|mo|hant)/.test(tag) ? "Hant" : "Hans";
  const best = preferred.find(({ locale }) => locale?.includes(script)) ?? preferred[0];
  return best.name;
}

/** The name to show someone who reads these languages, most preferred first. */
export function pickName(original: string, aliases: Alias[], languages: string[]) {
  const halves = splitTitle(original);
  for (const tag of languages) {
    const [language] = tag.split("-");
    const half = halves.find((name) => isWrittenIn(language, name));
    if (half) return half;
    if (isWrittenIn(language, original)) return original;
    const alias = aliasFor(tag, aliases);
    // The preferred name can be the original one, as with BLACKPINK in Chinese.
    if (alias) return isWrittenIn(language, alias) ? alias : original;
  }
  return original;
}

/** Languages from an Accept-Language header, such as "ko-KR,ko;q=0.9,en;q=0.8". */
export function parseLanguages(header: string | null) {
  return (header ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const q = params.find((param) => param.trim().startsWith("q="));
      return { tag, q: q ? Number(q.trim().slice(2)) : 1 };
    })
    .filter(({ tag, q }) => tag && tag !== "*" && q > 0)
    .sort((a, b) => b.q - a.q)
    .map(({ tag }) => tag);
}

/** Splits "A, B" when it isn't one artist's name. */
function artistsIn(names: Saved["names"], artist: string) {
  return names[artistKey(artist)] ? [artist] : artist.split(", ");
}

type Song = { title: string; artist: string; album: string | null };

/** Translates names into the languages of the browser that made the current request. */
export async function getLocalizer() {
  const [{ names }, requestHeaders] = await Promise.all([load(), headers()]);
  const languages = parseLanguages(requestHeaders.get("accept-language"));
  const pick = (original: string, key: string) =>
    pickName(original, names[key] ?? [], languages);

  const artist = (name: string) =>
    artistsIn(names, name)
      .map((one) => pick(one, artistKey(one)))
      .join(", ");
  const album = (title: string) => pick(title, albumKey(title));
  return {
    song: <T extends Song>(song: T): T => ({
      ...song,
      title: pick(song.title, songKey(song.album, song.title)),
      artist: artist(song.artist),
      album: song.album && album(song.album),
    }),
    album: <T extends SourceAlbum>(item: T): T => ({
      ...item,
      title: album(item.title),
      artist: artist(item.artist),
      artistLinks: item.artistLinks.map((link) => ({ ...link, name: artist(link.name) })),
    }),
    artist: <T extends SourceArtist>(item: T): T => ({ ...item, name: artist(item.name) }),
    /** For sorting names the way the reader expects. */
    compare: new Intl.Collator(languages[0], { numeric: true }).compare,
  };
}

/** Every known name, for searching and comparing. */
export async function getAllNames() {
  const { names } = await load();
  const all = (original: string, key: string) => [
    original,
    ...(names[key] ?? []).map((alias) => alias.name),
  ];
  return {
    song: (album: string | null, title: string) => all(title, songKey(album, title)),
    album: (title: string) => all(title, albumKey(title)),
    artist: (artist: string) => [
      artist,
      ...artistsIn(names, artist).flatMap((one) => all(one, artistKey(one))),
    ],
    /** The artists of a song, one by one. */
    artistsIn: (artist: string) => artistsIn(names, artist),
  };
}
