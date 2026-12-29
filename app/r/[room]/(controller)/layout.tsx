import { Suspense } from "react";
import { getAddress } from "@/lib/address";
import { getOnRequestSources, getSources } from "@/lib/sources";
import { LibraryUpdates } from "./library-updates";
import { NoPlayer } from "./no-player";
import { NowPlayingBar } from "./now-playing-bar";
import { SearchBox } from "./search-box";
import { Share } from "../share";
import { RoomLink } from "../room-link";

export default function ControllerLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 pt-6 pb-32">
        <header className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <RoomLink href="/" className="text-2xl font-semibold tracking-tight">
              openk
            </RoomLink>
            <nav aria-label="Room" className="flex flex-wrap items-center gap-x-4">
              {getSources()
                .filter((source) => source.library)
                .map(({ id, name }) => (
                  <RoomLink
                    key={id}
                    href={`/browse/${id}`}
                    className="flex h-11 items-center text-sm font-medium underline underline-offset-4"
                  >
                    Browse {name}
                  </RoomLink>
                ))}
              <Suspense fallback={null}>
                <ShareRoom />
              </Suspense>
            </nav>
          </div>
          <Suspense fallback={<div className="h-11" />}>
            <SearchBox more={getOnRequestSources()} />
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

async function ShareRoom() {
  return <Share address={await getAddress()} />;
}
