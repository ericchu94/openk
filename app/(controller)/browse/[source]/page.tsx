import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Albums, Artists, Songs } from "@/app/(controller)/results";
import { listTracks } from "@/lib/library";
import { getSource } from "@/lib/sources";

type Props = PageProps<"/browse/[source]">;

const TABS = [
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "tracks", label: "Songs" },
] as const;

/** Everything in a source that has a library, from A to Z. */
export default function BrowsePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  const [{ source: sourceId }, { show }] = await Promise.all([params, searchParams]);
  const source = getSource(sourceId);
  if (!source?.library) notFound();
  const tab = TABS.find(({ id }) => id === show) ?? TABS[0];

  const [all, downloaded] = await Promise.all([
    source.library().catch((error) => {
      console.error(`Loading the ${source.name} library failed.`, error);
      return null;
    }),
    listTracks(),
  ]);
  const info = { id: source.id, canDownload: Boolean(source.download) };

  return (
    <>
      <h1 className="text-2xl font-semibold">{source.name}</h1>
      {!all ? (
        <p role="alert" className="text-red-600 dark:text-red-400">
          Couldn&apos;t load {source.name}. See the server log for details.
        </p>
      ) : (
        <>
          <nav aria-label="Library" className="flex gap-2">
            {TABS.map(({ id, label }) => (
              // Replaces the page, so Back leaves the library instead of changing tabs.
              <Link
                key={id}
                href={`/browse/${source.id}?show=${id}`}
                replace
                scroll={false}
                aria-current={id === tab.id ? "page" : undefined}
                className="flex h-11 items-center gap-1.5 rounded-md border border-foreground/25 px-3 text-sm font-medium aria-[current]:bg-foreground aria-[current]:text-background"
              >
                {label} <span className="tabular-nums opacity-70">{all[id].length}</span>
              </Link>
            ))}
          </nav>
          {all[tab.id].length === 0 ? (
            <p className="text-foreground/70">Nothing here yet.</p>
          ) : tab.id === "albums" ? (
            <Albums source={info} albums={all.albums} />
          ) : tab.id === "artists" ? (
            <Artists source={info} artists={all.artists} />
          ) : (
            <Songs source={info} songs={all.tracks} library={downloaded} />
          )}
        </>
      )}
    </>
  );
}
