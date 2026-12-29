import { getTrack } from "@/lib/library";
import { getLyrics, getMatchedLyrics } from "@/lib/lyrics";

/**
 * Responds with the song's synced lyrics, or null if there are none. Add ?matched for the
 * version chosen by comparing it with the vocals.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const track = await getTrack((await params).id);
  if (!track) return Response.json({ error: "Song not found" }, { status: 404 });
  try {
    const matched = new URL(request.url).searchParams.has("matched");
    return Response.json(await (matched ? getMatchedLyrics : getLyrics)(track));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Couldn't get lyrics from LRCLIB." }, { status: 502 });
  }
}
