import path from "node:path";
import { builder, type IpadicFeatures, type Tokenizer } from "@sglkc/kuromoji";
import { romanize } from "es-hangul";
import { pinyin } from "pinyin-pro";
import ToJyutping from "to-jyutping";
import { toRomaji } from "wanakana";
import type { LyricLine, Lyrics, LyricWord } from "./lyrics";
import type { Chinese } from "./queue-types";
import { hasKana } from "./romanize";

/** Part of a line, with how to read it if it isn't in the Latin alphabet. */
type Part = { text: string; reading: string | null };

/**
 * Adds how to read Korean, Japanese and Chinese lyrics: Revised Romanization, romaji, and
 * jyutping or pinyin. Those come without tones, since the melody takes their place.
 */
export async function addReadings(lyrics: Lyrics, chinese: Chinese): Promise<Lyrics> {
  const texts = lyrics.lines.map(({ words }) => words.map(({ text }) => text).join(""));
  // Kanji and Chinese letters look the same, but only Japanese songs have kana.
  const japanese = texts.some(hasKana) ? await getJapanese() : null;
  return {
    ...lyrics,
    lines: lyrics.lines.map((line, i) => {
      const parts = japanese ? readJapanese(texts[i], japanese) : read(texts[i], chinese);
      return parts.some(({ reading }) => reading)
        ? { ...line, parts: splitWords(line, parts) }
        : line;
    }),
  };
}

const HANGUL_WORDS = /([가-힣]+)/;

function read(line: string, chinese: Chinese): Part[] {
  const letters = [...line];
  // Reads the whole line at once, since how a letter is read depends on the ones around it.
  const readings: (string | null)[] =
    chinese === "yue"
      ? ToJyutping.getJyutpingList(line).map(([, reading]) => reading?.replace(/\d/g, "") ?? null)
      : pinyin(line, { type: "array", toneType: "none" });
  const isUsable = readings.length === letters.length;
  const parts: Part[] = [];
  let at = 0;
  for (const text of line.split(HANGUL_WORDS)) {
    if (HANGUL_WORDS.test(text)) {
      parts.push({ text, reading: romanize(text) });
      at += text.length;
      continue;
    }
    for (const letter of text) {
      const isChinese = /\p{Script=Han}/u.test(letter);
      const last = parts.at(-1);
      if (isChinese) {
        const reading = isUsable ? readings[at] : null;
        parts.push({ text: letter, reading: reading === letter ? null : reading });
      } else if (last?.reading === null) {
        last.text += letter;
      } else {
        parts.push({ text: letter, reading: null });
      }
      at++;
    }
  }
  return parts;
}

type Japanese = Tokenizer<IpadicFeatures>;

const DICTIONARY = path.join(process.cwd(), "node_modules/@sglkc/kuromoji/dict");

// On globalThis since it takes a while to load.
const store = globalThis as typeof globalThis & { openkJapanese?: Promise<Japanese> };

/** The dictionary, for reading kanji. */
const getJapanese = () =>
  (store.openkJapanese ??= new Promise<Japanese>((resolve, reject) => {
    builder({ dicPath: DICTIONARY }).build((error, tokenizer) =>
      error ? reject(error) : resolve(tokenizer),
    );
  }).catch((error) => {
    store.openkJapanese = undefined;
    throw error;
  }));

function readJapanese(line: string, japanese: Japanese): Part[] {
  type Word = { text: string; kana: string | null; canExtend: boolean };
  const words: Word[] = [];
  for (const token of japanese.tokenize(line)) {
    const { surface_form: text, pos, pos_detail_1: detail } = token;
    const isJapanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
    const known = token.pronunciation ?? token.reading;
    const kana = !isJapanese
      ? null
      : known && known !== "*"
        ? known
        : /\p{Script=Han}/u.test(text)
          ? null
          : text;
    const last = words.at(-1);
    // Endings belong to the word they change: 行き + ます, 行っ + て.
    const isEnding = pos === "助動詞" || detail === "接尾" || detail === "接続助詞";
    if (last?.kana && kana && (/[ッっ]$/.test(last.kana) || (isEnding && last.canExtend))) {
      last.text += text;
      last.kana += kana;
    } else {
      const canExtend = pos === "動詞" || pos === "形容詞";
      words.push({ text, kana, canExtend });
    }
  }
  // Korean can appear in Japanese songs too.
  return words.flatMap(({ text, kana }) =>
    kana ? [{ text, reading: toRomajiWithMacrons(kana) }] : read(text, "cmn"),
  );
}

/** "トーキョー" as "tōkyō" instead of "tookyoo". */
const toRomajiWithMacrons = (kana: string) =>
  kana
    .split("ー")
    .map((part) => toRomaji(part))
    .join("\u0304")
    .normalize("NFC");

/** Divides a line's timed words over its parts. A word can span several, and vice versa. */
export function splitWords({ words }: LyricLine, parts: Part[]) {
  const pieces: (LyricWord & { from: number; to: number })[] = [];
  let at = 0;
  for (const word of words) {
    pieces.push({ ...word, from: at, to: (at += word.text.length) });
  }
  let from = 0;
  return parts.map(({ text, reading }) => {
    const start = from;
    const end = (from += text.length);
    const inside = pieces
      .filter((piece) => piece.to > start && piece.from < end)
      .map((piece): LyricWord => {
        // Letters share their word's time evenly.
        const timeAt = (position: number) =>
          piece.start +
          ((piece.end - piece.start) * (position - piece.from)) / (piece.to - piece.from);
        const first = Math.max(start, piece.from);
        const last = Math.min(end, piece.to);
        return {
          text: piece.text.slice(first - piece.from, last - piece.from),
          start: timeAt(first),
          end: timeAt(last),
        };
      });
    return { reading, words: inside };
  });
}
