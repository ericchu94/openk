import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getTrack } from "@/lib/library";
import { LIBRARY } from "@/lib/queue-types";
import { getSource } from "@/lib/sources";

type Props = PageProps<"/go/[source]/[id]/[to]">;

/** Leads from a song to its album or artist, looking up which one only when it's needed. */
export default function GoPage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Go params={params} />
    </Suspense>
  );
}

async function Go({ params }: Pick<Props, "params">): Promise<never> {
  const { source, id, to } = await params;
  for (const [sourceId, songId] of await findSong(source, id)) {
    const song = await getSource(sourceId)?.track(songId);
    const target = to === "album" ? song?.albumId : to === "artist" ? song?.artistId : null;
    if (target) redirect(`/browse/${sourceId}/${to}/${target}`);
  }
  notFound();
}

/** Library songs can come from several sources, and any that still has the song will do. */
async function findSong(source: string, id: string): Promise<[string, string][]> {
  if (source !== LIBRARY) return [[source, id]];
  return Object.entries((await getTrack(id))?.sources ?? {});
}
