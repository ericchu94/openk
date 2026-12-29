/** Where this browser keeps the code of the room it was last in. */
const KEY = "openk-room";

export const getLastRoom = () => localStorage.getItem(KEY);
export const setLastRoom = (code: string) => localStorage.setItem(KEY, code);
