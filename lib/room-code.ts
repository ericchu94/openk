/** Without vowels, so codes don't spell words, or letters that look like digits. */
export const ROOM_CODE_LETTERS = "BCDFGHJKMNPQRSTVWXYZ23456789";
export const ROOM_CODE_LENGTH = 4;

export const isRoomCode = (code: string) =>
  code.length === ROOM_CODE_LENGTH &&
  [...code].every((letter) => ROOM_CODE_LETTERS.includes(letter));

/** Codes are shown in capitals, but can be typed either way. */
export const cleanRoomCode = (text: string) =>
  text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, ROOM_CODE_LENGTH);
