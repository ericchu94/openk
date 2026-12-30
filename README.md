# openk

Splits songs into vocals and instrumental, locally, using
[audio-separator](https://github.com/nomadkaraoke/python-audio-separator).

## Setup

Needs Node, ffmpeg and pipx (`yay -S python-pipx`).

```bash
npm install
pipx install 'audio-separator[cpu]==0.49.2' \
  --pip-args='--extra-index-url https://download.pytorch.org/whl/cpu'
```

`audio-separator` must be on your `PATH`.

### GPU (optional, WSL with an AMD or Intel GPU)

Set `OPENK_GPU_DIR` in `.env.local` to the WSL path of a Windows folder that has a
Python 3.12 venv in `venv/` with `audio-separator[dml]==0.49.2` installed. If it is
unset, or a GPU run fails, the app uses the CPU.

### Jellyfin (optional)

Set `JELLYFIN_URL` and `JELLYFIN_API_KEY` in `.env.local`. Create the key in Jellyfin
under Dashboard > API Keys.

### YouTube Music (optional)

Set `OPENK_YOUTUBE=1` in `.env.local`, and install [yt-dlp](https://github.com/yt-dlp/yt-dlp)
and Deno (`yay -S yt-dlp deno`). This adds a **Search YouTube Music** button under the
search results. Songs you've queued from there also show up in normal searches and the
library.

Downloading from YouTube is against its terms of service, so whether to use this is up to
you. When it stops working, update yt-dlp first.

## Use

1. Run `npm run dev`, or `npm run build` and `npm start`.
2. Open `/` on the big screen, press **Start a room**, then **Start the player**. All
   sound comes from this window.
3. Scan the QR code with a phone on the same network, or open `/` there and enter the
   room's code. Search, and tap a song to queue it.

Each room has its own queue, history and settings. Rooms are deleted after a week without
use.

Songs come from Jellyfin, from audio files in `songs/` and, if you turn it on, from YouTube
Music. Queued songs are downloaded,
separated and given lyrics in the background, one at a time.

Anyone on the network can start a room, or control one if they know its code. There is no
login, and codes are too short to protect a room on the internet.

## How it works

- `lib/sources/`: where music comes from. To add one, implement `Source` from `types.ts`
  and list it in `index.ts`.
- `lib/rooms.ts`: finds, starts and deletes rooms. `lib/queue.ts` is one room's queue, which
  browsers follow through `/api/rooms/<code>/queue`.
- `lib/preparing.ts`: prepares every room's songs, one at a time.
- `data/tracks/<id>/`: everything about one song: the original, cover, lyrics and stems
  for each model. Delete `lyrics.json` or a model's folder to make it again.
- `data/rooms/<code>/`: a room's queue, settings, and the last 500 songs it played.
- `data/cache/`: copies of what sources returned. Safe to delete.

Lyrics come from [LRCLIB](https://lrclib.net), found by title, artist, album and length.
**Lyric timing** on the queue page chooses what happens next:

- **Word by word** also listens for each word in the separated vocals. This fixes lyrics
  made for another version of the song, and highlights every word as it's sung. It takes
  20 to 45 seconds per song on the CPU. Queued songs are done ahead of time, and one that
  plays sooner shows the best match meanwhile. It can't add lines that are missing from the lyrics.
- **Best match** compares every version it finds with the vocals, and uses the one timed
  best.
- **As found** uses the first match by name and length.

Each is saved in the song's folder, as `lyrics-aligned.json`, `lyrics-matched.json` and
`lyrics.json`. Word by word uses Meta's
[MMS model](https://huggingface.co/onnx-community/mms-300m-1130-forced-aligner-ONNX), which
is only for non-commercial use. It's downloaded into `models/` the first time (317 MB).

**Romanization** shows how to read Korean (Revised Romanization), Japanese (romaji),
Cantonese (jyutping) and Mandarin (pinyin) above the lyrics, without tones. Cantonese and Mandarin lyrics
are usually written the same way, so **Automatic** asks [MusicBrainz](https://musicbrainz.org)
which one a song is in. If it isn't listed, songs by artists from Hong Kong are read as
Cantonese and others as Mandarin. The other options decide it.

The first run downloads the separation model (64 MB) into `models/`. To try another model,
change `MODEL` in `lib/separator.ts`; `audio-separator --list_models` lists them.
