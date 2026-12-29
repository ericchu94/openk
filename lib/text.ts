/** Lower case letters and digits only, so "I’ve IVE" and "I've Ive" compare equal. */
export const simplify = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

const VERSION_WORDS = new Set(
  (
    "ver version english eng japanese jpn korean kor chinese mandarin spanish remix live " +
    "acoustic instrumental inst karaoke demo cover sped slowed nightcore"
  ).split(" "),
);

/** The words that mark another version, so "Song (English ver.)" can be told from "Song". */
export const versionOf = (title: string) =>
  [...new Set(simplify(title.replace(/[-()[\]]/g, " ")).split(" "))]
    .filter((word) => VERSION_WORDS.has(word))
    .map((word) => (word === "version" ? "ver" : word))
    .sort()
    .join(" ");
