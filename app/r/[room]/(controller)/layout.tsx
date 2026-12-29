import Link from "next/link";
import { Suspense } from "react";
import { getSources } from "@/lib/sources";
import { LibraryUpdates } from "./library-updates";
import { NoPlayer } from "./no-player";
import { NowPlayingBar } from "./now-playing-bar";
import { SearchBox } from "./search-box";

export default function ControllerLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 pt-6 pb-32">
        <header className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <Link href="/" className="text-2xl font-semibold tracking-tight">
              openk
            </Link>
            <nav aria-label="Browse" className="flex flex-wrap gap-x-4">
              {getSources()
                .filter((source) => source.library)
                .map(({ id, name }) => (
                  <Link
                    key={id}
                    href={`/browse/${id}`}
                    className="flex h-11 items-center text-sm font-medium underline underline-offset-4"
                  >
                    Browse {name}
                  </Link>
                ))}
            </nav>
          </div>
          <Suspense fallback={<div className="h-11" />}>
            <SearchBox />
          </Suspense>
        </header>
        <NoPlayer />
        {/* Isolated so nothing in the page can cover the search results or bottom bar. */}
        <main className="isolate space-y-8">{children}</main>
      </div>
      <LibraryUpdates />
      <Suspense fallback={null}>
        <NowPlayingBar />
      </Suspense>
    </>
  );
}
