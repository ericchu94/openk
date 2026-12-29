"use client";

import Form from "next/form";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Suggestions } from "../api/search/route";
import { Cover } from "../cover";
import { SongRow } from "./song-row";

const TYPING_PAUSE_MS = 120;

export function SearchBox() {
  const submitted = useSearchParams().get("q") ?? "";
  // Starts over with the new query after searching, or going back or forward.
  return <Search key={submitted} submitted={submitted} />;
}

function Search({ submitted }: { submitted: string }) {
  const [text, setText] = useState(submitted);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ query: string; suggestions: Suggestions } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const query = text.trim();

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
  }, [open, query]);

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
      ...(box.current?.querySelectorAll<HTMLElement>("[data-results] :is(a, button)") ??
        []),
    ];
    const step = e.key === "ArrowDown" ? 1 : -1;
    const next = items[items.indexOf(document.activeElement as HTMLElement) + step];
    if (!next) return;
    e.preventDefault();
    next.focus();
  }

  return (
    <div ref={box} className="relative" onKeyDown={onKeyDown}>
      <Form action="/" role="search" className="flex gap-2" onSubmit={() => setOpen(false)}>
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
          data-results
          className="absolute inset-x-0 top-full z-10 mt-2 max-h-[65dvh] overflow-y-auto overscroll-contain rounded-md border border-foreground/20 bg-background p-2 shadow-lg"
        >
          {failed || !found ? (
            <p role="alert" className="p-2">
              Search isn&apos;t working. Check the connection to openk.
            </p>
          ) : (
            <Results
              suggestions={found.suggestions}
              query={found.query}
              onNavigate={() => setOpen(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Results({
  suggestions,
  query,
  onNavigate,
}: {
  suggestions: Suggestions;
  query: string;
  onNavigate: () => void;
}) {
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
            onNavigate={onNavigate}
          />
        ))}
        {albums.map((album) => (
          <LinkRow
            key={album.id}
            href={`/browse/${source.id}/album/${album.id}`}
            image={album.image && `/api/image/${source.id}/${album.image}`}
            title={album.title}
            detail={`Album · ${album.artist}`}
            onNavigate={onNavigate}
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
            from={source.canDownload ? { source: source.id, songId: song.id } : null}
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
  onNavigate,
}: {
  href: string;
  image: string | null;
  title: string;
  detail: string;
  round?: boolean;
  onNavigate: () => void;
}) {
  return (
    <li>
      <Link
        href={href}
        onClick={onNavigate}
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
      </Link>
    </li>
  );
}
