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

## Use

1. Put `.wav` files in `songs/`. To convert a FLAC:
   `ffmpeg -i song.flac -map 0:a -c:a pcm_s16le songs/song.wav`
2. Run `npm run dev` and open http://localhost:3000.
3. Click **Separate vocals**, then use the faders to mix the two tracks. They are
   saved to `output/<song>/` as `instrumental.wav` and `vocals.wav`.

Lyrics come from [LRCLIB](https://lrclib.net) and highlight as they are sung. The app
looks a song up by the title, artist, album and length in the file, so the `.wav` needs
title and artist tags (ffmpeg keeps them when converting). Lyrics are saved to
`lyrics/`; delete a file there to fetch it again.

The first run downloads the model (64 MB) into `models/`. To try another model,
change `MODEL` in `lib/separator.ts`; `audio-separator --list_models` lists them.
