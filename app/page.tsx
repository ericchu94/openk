import { Suspense } from "react";
import { connection } from "next/server";
import { listSongs } from "@/lib/songs";
import { SongCard } from "./song-card";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-8 px-5 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">openk</h1>
      <Suspense fallback={<p>Loading songs…</p>}>
        <SongList />
      </Suspense>
    </main>
  );
}

async function SongList() {
  await connection(); // read the songs folder on every request
  const songs = await listSongs();

  if (songs.length === 0) {
    return (
      <p>
        No songs yet. Put a .wav file in the <code>songs/</code> folder and
        reload.
      </p>
    );
  }
  return (
    <ul className="space-y-5">
      {songs.map((song) => (
        <SongCard key={song.name} song={song} />
      ))}
    </ul>
  );
}
