import { pinyin } from "pinyin-pro";
import { toRomaji } from "wanakana";

/** Part of a line that is highlighted as one: a word, or one Chinese or Japanese letter. */
export type Unit = {
  text: string;
  /** Roughly how it sounds, in the letters a to z. Empty if we can't tell. */
  sound: string;
};

const STARTS = "g kk n d tt r m b pp s ss  j jj ch k t p h".split(" ");
const VOWELS =
  "a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i".split(" ");
const ENDS = " k k k n n n t l k m l l l l l m p p t t ng t t k t p t".split(" ");

/** Korean letters are built from a start, a vowel and an end, in a fixed order. */
function hangulSound(letter: string) {
  const n = letter.charCodeAt(0) - 0xac00;
  return (
    STARTS[Math.floor(n / 588)] + VOWELS[Math.floor((n % 588) / 28)] + ENDS[n % 28]
  );
}

const IS_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
export const hasKana = (text: string) => IS_KANA.test(text);

/**
 * Splits a line into units and spells out how each sounds. Chinese is spelled as Mandarin:
 * it's close enough for Cantonese too. How Japanese reads Chinese letters depends on the
 * word, so in Japanese songs those are left empty.
 */
export function toUnits(line: string, isJapanese: boolean): Unit[] {
  const letters = [...line];
  const mandarin = isJapanese ? [] : pinyin(line, { toneType: "none", type: "array" });
  const units: (Unit & { alone: boolean })[] = [];
  letters.forEach((letter, i) => {
    let sound = "";
    let alone = false;
    if (/\p{Script=Hangul}/u.test(letter)) {
      if (/[가-힣]/.test(letter)) sound = hangulSound(letter);
    } else if (/\p{Script=Han}/u.test(letter)) {
      alone = true;
      sound = mandarin.length === letters.length ? mandarin[i] : "";
    } else if (IS_KANA.test(letter)) {
      alone = true;
      sound = /[っッ]/.test(letter) ? "" : toRomaji(letter);
    } else {
      sound = letter.replace("’", "'");
    }
    sound = sound
      .normalize("NFD")
      .toLowerCase()
      .replace(/[^a-z']/g, "");

    const last = units.at(-1);
    const isLetter = /[\p{L}\p{N}]/u.test(letter);
    // An opening bracket belongs to the word after it, other marks to the one before.
    const opens = /[\p{Ps}\p{Pi}]/u.test(letter);
    const onlyMarks = last && !/[\p{L}\p{N}]/u.test(last.text);
    const isNew =
      !last || opens || (isLetter && (alone || last.alone || /\s$/.test(last.text)));
    if (!last || (isNew && !onlyMarks)) {
      units.push({ text: letter, sound, alone });
    } else {
      last.text += letter;
      last.sound += sound;
      last.alone ||= alone;
    }
  });
  return units.map(({ text, sound }) => ({ text, sound }));
}
