/** MusicBrainz allows one request a second. */
const REQUEST_GAP_MS = 1200;

// On globalThis so every route shares one line.
const store = globalThis as typeof globalThis & {
  openkMusicBrainz?: Promise<unknown>;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks MusicBrainz for something, after any earlier requests are done. */
export function askMusicBrainz<T>(path: string, params: Record<string, string>) {
  const url = `https://musicbrainz.org/ws/2/${path}?${new URLSearchParams({ ...params, fmt: "json" })}`;
  const result = (store.openkMusicBrainz ?? Promise.resolve()).then(() => ask<T>(url));
  store.openkMusicBrainz = result.catch(() => {});
  return result;
}

async function ask<T>(url: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await wait(REQUEST_GAP_MS * attempt);
    const res = await fetch(url, {
      headers: { "User-Agent": "karaoke-player/0.1" },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return res.json();
    // 503 means we're going too fast.
    if (res.status !== 503 || attempt === 5) {
      throw new Error(`MusicBrainz returned ${res.status}`);
    }
  }
}
