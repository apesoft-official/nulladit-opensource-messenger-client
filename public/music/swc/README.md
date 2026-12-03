# SWC soundtrack

Add the MP3s you want to publish directly in this folder. Prefix the filenames with numbers to set the order, for example `01 - First Track.mp3` and `02 - Second Track.mp3`. The static build discovers the files and generates the playlist automatically. Each file must be nonempty and at most 25 MiB for Cloudflare Pages.

Once the files land on `main`, the existing Pages build publishes the playlist at `/music/swc/playlist.json`. The client uses only these same-origin audio files.
