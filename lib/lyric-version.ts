import type { Lyrics } from "./lyrics";

// The same song is often listed in several versions under one name: in its own script,
// romanized, or translated. They have the same timing, so matching to the vocals can't tell
// them apart. LRCLIB doesn't say which are romanized, and only half have a language.

const EAST_ASIAN =
  /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const EAST_ASIAN_LANGUAGE = /^(ko|ja|zh)\b/i;

/** With a smaller share than this in the original script, it may be a translation. */
const MIN_ORIGINALS = 0.2;
/** Versions whose shares of East Asian lines differ by less are the same language. */
const SAME_LANGUAGE = 0.2;

/** How many lines have Korean, Japanese or Chinese script, from 0 to 1. */
function eastAsianShare({ lines }: Lyrics) {
  const found = lines.filter(({ words }) =>
    words.some(({ text }) => EAST_ASIAN.test(text)),
  );
  return found.length / lines.length;
}

/**
 * Keeps only the lyrics in the song's most likely language and script, in the same order.
 * Pass every copy that was found, since the most common version is usually right.
 */
export function keepLikelyVersion(found: Lyrics[]): Lyrics[] {
  const all = found.map((lyrics) => ({ lyrics, eastAsian: eastAsianShare(lyrics) }));
  const originals = all.filter(({ eastAsian }) => eastAsian > 0).length;

  const kept = all.filter(({ lyrics: { language }, eastAsian }) => {
    if (eastAsian > 0 || originals === 0) return true;
    // In Latin letters, although others have the original script.
    if (language) return !EAST_ASIAN_LANGUAGE.test(language);
    return originals < all.length * MIN_ORIGINALS;
  });

  const groups = kept.map((a) =>
    kept.filter((b) => Math.abs(a.eastAsian - b.eastAsian) < SAME_LANGUAGE),
  );
  const largest = Math.max(...groups.map((group) => group.length));
  const likely = groups.find((group) => group.length === largest) ?? [];
  return likely.map(({ lyrics }) => lyrics);
}
