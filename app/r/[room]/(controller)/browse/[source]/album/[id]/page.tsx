import { Fragment, Suspense } from "react";
import { notFound } from "next/navigation";
import { listTracks } from "@/lib/library";
import { getLocalizer } from "@/lib/names";
import { getSource } from "@/lib/sources";
import { Cover } from "@/app/r/[room]/cover";
import { from, Songs } from "@/app/r/[room]/(controller)/results";
import { RoomLink } from "@/app/r/[room]/room-link";

type Props = PageProps<"/r/[room]/browse/[source]/album/[id]">;

export default function AlbumPage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { source: sourceId, id } = await params;
  const source = getSource(sourceId);
  const [found, library] = await Promise.all([source?.album(id), listTracks()]);
  if (!source || !found) notFound();
  const info = { id: source.id, canDownload: Boolean(source.download) };
  const { tracks } = found;
  const album = (await getLocalizer()).album(found.album);

  return (
    <>
      <div className="flex items-center gap-4">
        <Cover
          src={album.image && `/api/image/${source.id}/${album.image}`}
          name={album.title}
          className="size-32 rounded-md text-3xl"
        />
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold break-words">{album.title}</h1>
          <p className="text-foreground/70">
            {album.artistLinks.length === 0
              ? album.artist
              : album.artistLinks.map((artist, i) => (
                  <Fragment key={artist.id}>
                    {i > 0 && ", "}
                    <RoomLink
                      href={`/browse/${source.id}/artist/${artist.id}`}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      {artist.name}
                    </RoomLink>
                  </Fragment>
                ))}
            {album.year && ` · ${album.year}`}
          </p>
        </div>
      </div>
      <Songs songs={from(info, tracks)} library={library} linkToAlbum={false} />
    </>
  );
}
