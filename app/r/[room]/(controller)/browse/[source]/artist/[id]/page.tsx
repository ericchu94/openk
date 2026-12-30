import { Suspense } from "react";
import { notFound } from "next/navigation";
import { listTracks } from "@/lib/library";
import { getLocalizer } from "@/lib/names";
import { getArtist } from "@/lib/search";
import { Cover } from "@/app/r/[room]/cover";
import { Albums, from, Section, Songs } from "@/app/r/[room]/(controller)/results";

type Props = PageProps<"/r/[room]/browse/[source]/artist/[id]">;

export default function ArtistPage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { source, id } = await params;
  const [found, library] = await Promise.all([getArtist(source, id), listTracks()]);
  if (!found) notFound();
  const { albums } = found;
  const songs = found.songs.flatMap(({ source, tracks }) => from(source, tracks));
  const artist = (await getLocalizer()).artist(found.artist);

  return (
    <>
      <div className="flex items-center gap-4">
        <Cover
          src={artist.image && `/api/image/${source}/${artist.image}`}
          name={artist.name}
          className="size-32 rounded-full text-3xl"
        />
        <h1 className="min-w-0 text-2xl font-semibold break-words">{artist.name}</h1>
      </div>
      {albums.length > 0 && (
        <Section title="Albums">
          <Albums albums={from({ id: source, canDownload: true }, albums)} />
        </Section>
      )}
      {songs.length > 0 && (
        <Section title="Songs">
          <Songs songs={songs} library={library} />
        </Section>
      )}
    </>
  );
}
