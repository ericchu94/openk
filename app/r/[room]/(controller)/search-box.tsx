"use client";

import Form from "next/form";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Suggestions } from "@/app/api/search/route";
import { Cover } from "../cover";
import { useQueue, useRoom } from "../use-queue";
import { SongRow } from "./song-row";
import { RoomLink } from "../room-link";
import { moreHref } from "./more-href";

const TYPING_PAUSE_MS = 120;

type MoreSource = { id: string; name: string };

/** `more` are the sources that are only searched on request. */
export function SearchBox({ more }: { more: MoreSource[] }) {
  const submitted = useSearchParams().get("q") ?? "";
  // Starts over with the new query after searching, or going back or forward.
  return <Search key={submitted} submitted={submitted} more={more} />;
}

function Search({ submitted, more }: { submitted: string; more: MoreSource[] }) {
  const [text, setText] = useState(submitted);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ query: string; suggestions: Suggestions } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const query = text.trim();
  const room = useRoom();
  const musicVersion = useQueue().state?.libraryVersion;

  useEffect(() => {
    if (!open || !query) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Search returned ${res.status}`);
        setFound({ query, suggestions: await res.json() });
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Searches again when new music turns up, so it appears without retyping.
  }, [open, query, musicVersion]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
      input.current?.focus();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [
      input.current,
      ...(box.current?.querySelectorAll<HTMLElement>("[data-result]") ?? []),
    ];
    const step = e.key === "ArrowDown" ? 1 : -1;
    const next = items[items.indexOf(document.activeElement as HTMLElement) + step];
    if (!next) return;
    e.preventDefault();
    next.focus();
  }

  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown}>
      <Form
        action={`/r/${room}`}
        role="search"
        className="flex gap-2"
        onSubmit={() => setOpen(false)}
      >
        <input
          ref={input}
          type="search"
          name="q"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          autoComplete="off"
          placeholder="Artist, album or song"
          aria-label="Search for music"
          className="h-11 min-w-0 flex-1 rounded-md border border-foreground/25 bg-transparent px-3 text-base"
        />
        <button className="h-11 cursor-pointer rounded-md bg-foreground px-4 text-sm font-medium text-background">
          Search
        </button>
      </Form>
      {open && query && (failed || found) && (
        <div
          onClick={(e) => {
            if ((e.target as Element).closest("a")) setOpen(false);
          }}
          className="absolute inset-x-0 top-full z-10 mt-2 max-h-[65dvh] overflow-y-auto overscroll-contain rounded-md border border-foreground/20 bg-background p-2 shadow-lg"
        >
          {failed || !found ? (
            <p role="alert" className="p-2">
              Search isn&apos;t working. Check the connection to openk.
            </p>
          ) : (
            <Results suggestions={found.suggestions} query={found.query} />
          )}
          {more.length > 0 && (
            <div className="mt-2 border-t border-foreground/15 pt-2">
              {more.map((source) => (
                <RoomLink
                  key={source.id}
                  href={moreHref(source.id, query)}
                  prefetch={false}
                  data-result
                  className="flex min-h-11 items-center rounded-md px-2 font-medium hover:bg-foreground/5"
                >
                  Search {source.name} for “{query}”
                </RoomLink>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Results({ suggestions, query }: { suggestions: Suggestions; query: string }) {
  const shown = suggestions.filter(
    (s) => s.failed || s.artists.length + s.albums.length + s.songs.length > 0,
  );
  if (shown.length === 0) return <p className="p-2">No results for “{query}”.</p>;

  return shown.map(({ source, failed, artists, albums, songs }) => (
    <section key={source.id} aria-label={source.name}>
      <p className="px-2 pt-2 pb-1 text-sm text-foreground/70">
        {failed ? `Couldn't search ${source.name}` : source.name}
      </p>
      <ul>
        {artists.map((artist) => (
          <LinkRow
            key={artist.id}
            href={`/browse/${source.id}/artist/${artist.id}`}
            image={artist.image && `/api/image/${source.id}/${artist.image}`}
            title={artist.name}
            detail="Artist"
            round
          />
        ))}
        {albums.map((album) => (
          <LinkRow
            key={album.id}
            href={`/browse/${source.id}/album/${album.id}`}
            image={album.image && `/api/image/${source.id}/${album.image}`}
            title={album.title}
            detail={`Album · ${album.artist}`}
          />
        ))}
        {songs.map((song) => (
          <SongRow
            key={song.id}
            title={song.title}
            artist={song.artist}
            album={song.album}
            duration={song.duration}
            image={song.image && `/api/image/${source.id}/${song.image}`}
            inLibrary={song.inLibrary}
            source={source.id}
            songId={song.id}
            canPlay={source.canDownload}
            linkToAlbum={song.albumId !== null}
          />
        ))}
      </ul>
    </section>
  ));
}

function LinkRow({
  href,
  image,
  title,
  detail,
  round = false,
}: {
  href: `/${string}`;
  image: string | null;
  title: string;
  detail: string;
  round?: boolean;
}) {
  return (
    <li>
      <RoomLink
        href={href}
        data-result
        className="flex items-center gap-3 rounded-md p-2 hover:bg-foreground/5"
      >
        <Cover
          src={image}
          name={title}
          className={`size-12 ${round ? "rounded-full" : "rounded"}`}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-sm text-foreground/70">{detail}</span>
        </span>
      </RoomLink>
    </li>
  );
}
