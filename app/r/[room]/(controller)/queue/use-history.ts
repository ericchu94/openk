import { useEffect, useState } from "react";
import type { PlayedSong } from "@/lib/queue-types";

/** Songs already played, oldest first. Loads again whenever `version` changes. */
export function useHistory(version: string): PlayedSong[] {
  const [songs, setSongs] = useState<PlayedSong[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/history", { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`History returned ${res.status}`);
        setSongs(((await res.json()) as PlayedSong[]).reverse());
      })
      .catch((error) => {
        // Keep showing what we have. The queue still works without it.
        if (!controller.signal.aborted) console.error(error);
      });
    return () => controller.abort();
  }, [version]);

  return songs;
}
