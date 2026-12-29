import { readFile } from "node:fs/promises";
import { getTrack, trackFile } from "@/lib/library";
import { imageResponse } from "@/lib/image-response";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const track = await getTrack((await params).id);
  return imageResponse(
    track?.cover
      ? await readFile(trackFile(track.id, track.cover)).catch(() => null)
      : null,
  );
}
