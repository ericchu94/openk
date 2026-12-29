import Link from "next/link";
import { Suspense } from "react";
import { NoPlayer } from "./no-player";
import { NowPlayingBar } from "./now-playing-bar";
import { SearchBox } from "./search-box";

export default function ControllerLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-2xl space-y-6 px-4 pt-6 pb-32">
        <header className="space-y-4">
          <Link href="/" className="block w-fit text-2xl font-semibold tracking-tight">
            openk
          </Link>
          <Suspense fallback={<div className="h-11" />}>
            <SearchBox />
          </Suspense>
        </header>
        <NoPlayer />
        <main className="space-y-8">{children}</main>
      </div>
      <Suspense fallback={null}>
        <NowPlayingBar />
      </Suspense>
    </>
  );
}
