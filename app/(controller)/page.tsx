import { Suspense } from "react";
import { connection } from "next/server";
import { findInLibrary, listTracks, type Track } from "@/lib/library";
import { LIBRARY } from "@/lib/queue-types";
import { searchAll, type SourceSearch } from "@/lib/sources";
import { listLocal, local } from "@/lib/sources/local";
import { Albums, Artists, Section, Songs } from "./results";
import { SongRow } from "./song-row";

const MAX_SONGS = 50;
const MAX_CARDS = 12;

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim();
  return query ? <Search query={query} /> : <Library />;
}

async function Library() {
  await connection(); // read the folders on every request
  const [library, songs] = await Promise.all([listTracks(), listLocal()]);
  const newSongs = songs.filter((song) => !findInLibrary(library, local.id, song));

  return (
    <>
      <Section title="Library">
        {library.length === 0 ? (
          <p className="text-foreground/70">
            Nothing here yet. Search for a song, or put audio files in the{" "}
            <code>songs/</code> folder.
          </p>
        ) : (
          <ul className="-mx-2">
            {library.map((track) => (
              <SongRow
                key={track.id}
                title={track.title}
                artist={track.artist}
                album={track.album}
                duration={track.duration}
                image={track.cover && `/api/tracks/${track.id}/cover`}
                inLibrary={false}
                source={LIBRARY}
                songId={track.id}
                canPlay
              />
            ))}
          </ul>
        )}
      </Section>
      {newSongs.length > 0 && (
        <Section title="New in the songs folder">
          <Songs source={{ id: local.id, canDownload: true }} songs={newSongs} library={library} />
        </Section>
      )}
    </>
  );
}

async function Search({ query }: { query: string }) {
  const [library, searches] = await Promise.all([listTracks(), searchAll(query)]);
  const shown = searches.filter(({ results }) => !results || !isEmpty(results));

  if (shown.length === 0) return <p>No results for “{query}”.</p>;
  return shown.map((search) => (
    <SourceResults key={search.source.id} search={search} library={library} />
  ));
}

const isEmpty = (results: NonNullable<SourceSearch["results"]>) =>
  results.tracks.length + results.albums.length + results.artists.length === 0;

function SourceResults({
  search: { source, results },
  library,
}: {
  search: SourceSearch;
  library: Track[];
}) {
  if (!results) {
    return (
      <Section title={source.name}>
        <p role="alert" className="text-red-600 dark:text-red-400">
          Couldn&apos;t search {source.name}. See the server log for details.
        </p>
      </Section>
    );
  }
  const { artists, albums, tracks } = results;
  return (
    <div className="space-y-8">
      <p className="border-b border-foreground/15 pb-2 text-sm text-foreground/70">
        From {source.name}
      </p>
      {artists.length > 0 && (
        <Section title="Artists">
          <Artists source={source} artists={artists.slice(0, MAX_CARDS)} />
        </Section>
      )}
      {albums.length > 0 && (
        <Section title="Albums">
          <Albums source={source} albums={albums.slice(0, MAX_CARDS)} />
        </Section>
      )}
      {tracks.length > 0 && (
        <Section title="Songs">
          <Songs source={source} songs={tracks.slice(0, MAX_SONGS)} library={library} />
          {tracks.length > MAX_SONGS && (
            <p className="text-sm text-foreground/70">
              Showing {MAX_SONGS} of {tracks.length} songs. Add another word to narrow it
              down.
            </p>
          )}
        </Section>
      )}
    </div>
  );
}
