import { stat } from "node:fs/promises";
import { getLyrics } from "@/lib/lyrics";
import { audioPath } from "@/lib/songs";

/** Responds with the song's synced lyrics, or null if there are none. */
export async function GET(request: Request) {
  const name = new URL(request.url).searchParams.get("name") ?? "";
  const file = audioPath("original", name);
  if (!file || !(await stat(file).catch(() => null))) {
    return Response.json({ error: "Song not found" }, { status: 404 });
  }
  try {
    return Response.json(await getLyrics(file));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Couldn't get lyrics from LRCLIB." }, { status: 502 });
  }
}
