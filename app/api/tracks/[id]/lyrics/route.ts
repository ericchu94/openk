import { chineseSoon } from "@/lib/chinese";
import { getTrack } from "@/lib/library";
import { lyricsTimedBy } from "@/lib/lyrics";
import { LYRIC_TIMINGS, ROMANIZATIONS } from "@/lib/queue-types";
import { addReadings } from "@/lib/readings";

/**
 * Responds with the song's synced lyrics, or null if there are none. Choose how they are
 * timed with ?timing=, one of LYRIC_TIMINGS, and whether they come with how to read them
 * with ?romanization=, one of ROMANIZATIONS.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const track = await getTrack((await params).id);
  if (!track) return Response.json({ error: "Song not found" }, { status: 404 });
  try {
    const params = new URL(request.url).searchParams;
    const timing =
      LYRIC_TIMINGS.find((one) => one === params.get("timing")) ?? "original";
    const romanization =
      ROMANIZATIONS.find((one) => one === params.get("romanization")) ?? "off";
    const lyrics = await lyricsTimedBy[timing](track);
    if (!lyrics || romanization === "off") return Response.json(lyrics);
    const chinese =
      romanization === "auto" ? await chineseSoon(track, lyrics) : romanization;
    if (chinese === "later") return Response.json({ ...lyrics, readingsLater: true });
    return Response.json(await addReadings(lyrics, chinese ?? "cmn"));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Couldn't get lyrics from LRCLIB." }, { status: 502 });
  }
}
