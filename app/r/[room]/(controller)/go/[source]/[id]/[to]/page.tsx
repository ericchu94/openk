import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getSource } from "@/lib/sources";

type Props = PageProps<"/r/[room]/go/[source]/[id]/[to]">;

/** Leads from a song to its album or artist, looking up which one only when it's needed. */
export default function GoPage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Go params={params} />
    </Suspense>
  );
}

async function Go({ params }: Pick<Props, "params">): Promise<never> {
  const { room, source, id, to } = await params;
  const song = await getSource(source)?.track(id);
  const target = to === "album" ? song?.albumId : to === "artist" ? song?.artistId : null;
  if (!target) notFound();
  redirect(`/r/${room}/browse/${source}/${to}/${target}`);
}
