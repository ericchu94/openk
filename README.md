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

## Use

1. Run `npm run dev`, or `npm run build` and `npm start`.
2. Open `/player` on the big screen and press **Start the player**. All sound comes from
   this window.
3. Open `/` on a phone on the same network. The player shows the address. Search, and tap
   a song to queue it.

Songs come from Jellyfin and from audio files in `songs/`. Queued songs are downloaded,
separated and given lyrics in the background, one at a time.

Anyone on the network can control the queue. There is no login.

## How it works

- `lib/sources/`: where music comes from. To add one, implement `Source` from `types.ts`
  and list it in `index.ts`.
- `lib/queue.ts`: the queue that the player and controllers share, which also prepares
  songs. Browsers follow it through `/api/queue`.
- `data/tracks/<id>/`: everything about one song: the original, cover, lyrics and stems
  for each model. Delete `lyrics.json` or a model's folder to make it again.
- `data/queue.json` and `data/history.json`: the queue, and the last 500 songs played.
- `data/cache/`: copies of what sources returned. Safe to delete.

Lyrics come from [LRCLIB](https://lrclib.net), found by title, artist, album and length.
With **Match lyrics to the vocals** on (on the queue page), the app compares every version
it finds with the separated vocals and uses the one timed best. Both are saved, as
`lyrics.json` and `lyrics-matched.json`.

The first run downloads the model (64 MB) into `models/`. To try another model,
change `MODEL` in `lib/separator.ts`; `audio-separator --list_models` lists them.
