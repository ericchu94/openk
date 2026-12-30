import { getTrack } from "@/lib/library";
import { lyricsTimedBy } from "@/lib/lyrics";
import { LYRIC_TIMINGS } from "@/lib/queue-types";

/**
 * Responds with the song's synced lyrics, or null if there are none. Choose how they are
 * timed with ?timing=, one of LYRIC_TIMINGS.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const track = await getTrack((await params).id);
  if (!track) return Response.json({ error: "Song not found" }, { status: 404 });
  try {
    const wanted = new URL(request.url).searchParams.get("timing");
    const timing = LYRIC_TIMINGS.find((one) => one === wanted) ?? "original";
    return Response.json(await lyricsTimedBy[timing](track));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Couldn't get lyrics from LRCLIB." }, { status: 502 });
  }
}
