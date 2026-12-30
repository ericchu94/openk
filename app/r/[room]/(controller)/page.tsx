import { Suspense } from "react";
import { listTracks, type Track } from "@/lib/library";
import { searchAll, type SourceSearch } from "@/lib/search";
import { getOnRequestSources } from "@/lib/sources";
import { RoomLink } from "../room-link";
import { moreHref } from "./more-href";
import { QueueView } from "./queue/view";
import { Albums, Artists, from as itemsFrom, Section, Songs } from "./results";

const MAX_SONGS = 50;
const MAX_CARDS = 12;

export default function Home({ searchParams }: PageProps<"/r/[room]">) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: Pick<PageProps<"/r/[room]">, "searchParams">) {
  const { q, from } = await searchParams;
  const query = first(q)?.trim();
  return query ? <Search query={query} from={first(from)} /> : <QueueView />;
}

const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);

async function Search({ query, from }: { query: string; from?: string }) {
  const [library, searches] = await Promise.all([listTracks(), searchAll(query, from)]);
  const shown = searches.filter(({ results }) => !results || !isEmpty(results));

  return (
    <>
      {shown.length === 0 && <p>No results for “{query}”.</p>}
      {shown.map((search) => (
        <SourceResults key={search.source.id} search={search} library={library} />
      ))}
      {!from &&
        getOnRequestSources().map(({ id, name }) => (
          <RoomLink
            key={id}
            href={moreHref(id, query)}
            prefetch={false}
            className="flex min-h-11 items-center justify-center rounded-md border border-foreground/25 px-4 py-2 text-center text-sm font-medium hover:bg-foreground/5"
          >
            Search {name} for “{query}”
          </RoomLink>
        ))}
    </>
  );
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
          <Artists artists={itemsFrom(source, artists.slice(0, MAX_CARDS))} />
        </Section>
      )}
      {albums.length > 0 && (
        <Section title="Albums">
          <Albums albums={itemsFrom(source, albums.slice(0, MAX_CARDS))} />
        </Section>
      )}
      {tracks.length > 0 && (
        <Section title="Songs">
          <Songs songs={itemsFrom(source, tracks.slice(0, MAX_SONGS))} library={library} />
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
