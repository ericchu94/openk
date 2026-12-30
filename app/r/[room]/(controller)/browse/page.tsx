import { Suspense } from "react";
import { Albums, Artists, from, Songs } from "@/app/r/[room]/(controller)/results";
import { listTracks } from "@/lib/library";
import { getLocalizer } from "@/lib/names";
import { browseAll } from "@/lib/search";
import { RoomLink } from "@/app/r/[room]/room-link";

type Props = PageProps<"/r/[room]/browse">;

const TABS = [
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "tracks", label: "Songs" },
] as const;

/** Everything you have from all sources together, from A to Z. */
export default function BrowsePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: Props) {
  const { show } = await searchParams;
  const tab = TABS.find(({ id }) => id === show) ?? TABS[0];

  const [found, downloaded, local] = await Promise.all([
    browseAll(),
    listTracks(),
    getLocalizer(),
  ]);
  /** By the name that is shown, which can be a translation. "The" doesn't count. */
  function sorted<T>(items: T[], name: (item: T) => string) {
    return items
      .map((item) => ({ item, name: name(item).replace(/^(the|an?) /i, "") }))
      .sort((a, b) => local.compare(a.name, b.name))
      .map(({ item }) => item);
  }
  const all = {
    albums: found.flatMap(({ source, results }) => from(source, results?.albums ?? [])),
    artists: found.flatMap(({ source, results }) => from(source, results?.artists ?? [])),
    tracks: found.flatMap(({ source, results }) => from(source, results?.tracks ?? [])),
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">Library</h1>
      {found
        .filter(({ results }) => !results)
        .map(({ source }) => (
          <p key={source.id} role="alert" className="text-red-600 dark:text-red-400">
            Couldn&apos;t load {source.name}. See the server log for details.
          </p>
        ))}
      <nav aria-label="Library" className="flex gap-2">
        {TABS.map(({ id, label }) => (
          // Replaces the page, so Back leaves the library instead of changing tabs.
          <RoomLink
            key={id}
            href={`/browse?show=${id}`}
            replace
            scroll={false}
            aria-current={id === tab.id ? "page" : undefined}
            className="flex h-11 items-center gap-1.5 rounded-md border border-foreground/25 px-3 text-sm font-medium aria-[current]:bg-foreground aria-[current]:text-background"
          >
            {label} <span className="tabular-nums opacity-70">{all[id].length}</span>
          </RoomLink>
        ))}
      </nav>
      {all[tab.id].length === 0 ? (
        <p className="text-foreground/70">Nothing here yet.</p>
      ) : tab.id === "albums" ? (
        <Albums albums={sorted(all.albums, (album) => local.album(album).title)} />
      ) : tab.id === "artists" ? (
        <Artists artists={sorted(all.artists, (artist) => local.artist(artist).name)} />
      ) : (
        <Songs
          songs={sorted(all.tracks, (song) => local.song(song).title)}
          library={downloaded}
        />
      )}
    </>
  );
}
