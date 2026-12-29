import { getTrack } from "@/lib/library";
import { getLyrics } from "@/lib/lyrics";

/** Responds with the song's synced lyrics, or null if there are none. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const track = await getTrack((await params).id);
  if (!track) return Response.json({ error: "Song not found" }, { status: 404 });
  try {
    return Response.json(await getLyrics(track));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Couldn't get lyrics from LRCLIB." }, { status: 502 });
  }
}
