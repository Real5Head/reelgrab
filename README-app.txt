ReelGrab 1.1 for Windows (x64)
==============================
Downloader + converter in one app.

Run it
------
1. Unzip the folder anywhere (Desktop, Documents, D:\Apps...). Keep all files together.
2. Double-click ReelGrab.exe.
3. Windows may show "Windows protected your PC" because the app isn't code-signed.
   Click "More info" then "Run anyway". This only happens once.
4. First launch downloads the engine (yt-dlp, FFmpeg, Deno, about 160 MB) into
   %APPDATA%\ReelGrab\engine. After that it works offline-ready and yt-dlp updates itself daily.

Tip: right-click ReelGrab.exe > Send to > Desktop (create shortcut), or pin it to the taskbar.

Using it
--------
- Paste a link (or press Ctrl+V anywhere, or drag a link from the browser onto the window).
- Pick Original, Editing MP4 or Audio only, pick the quality, hit Download.
  * Original: best quality as the site serves it (4K/8K on YouTube are VP9/AV1, saved as MP4 or MKV).
  * Editing MP4: H.264 + AAC that opens cleanly in Premiere/Resolve. For 1440p and up it converts
    after downloading, on your NVIDIA/Intel/AMD GPU when available.
  * Audio only: MP3, M4A, WAV or original.
- Playlists and channels: paste the playlist or channel link, tick the videos you want.
- Paste several links at once to queue them all with your default settings.
- Subtitles: pick a language in the download window, save as .srt and/or embed.

Converting (the Convert tab)
----------------------------
- Drop videos, audio or images anywhere on the window (or a whole folder), or click Choose files.
- "All files" sets one format for everything: H.264, HEVC, AV1, WebM, ProRes 422 / HQ / Proxy,
  DNxHR HQ, Remux, GIF, Animated WebP, MP3, M4A, WAV, FLAC, PNG, JPEG, WebP.
- The sliders button on a file opens its options: quality, resize (4K down to 240p),
  target size (e.g. under 10 MB), frame rate, remove audio. "Use these settings for all files" copies them.
- The crop button opens the editor: trim with the timeline (Space plays, I / O set start and end),
  crop with ratio presets (16:9, 9:16, 1:1, 4:5...), rotate and flip. Can apply to every file at once.
- Converted files are saved next to the originals and never overwrite anything ("clip (1).mp4").
- Finished downloads have a convert button to send them straight to the converter.
- H.264 / HEVC / AV1 use your NVIDIA, Intel or AMD GPU when available, and fall back to the CPU.

If YouTube says "confirm you're not a bot" or a video is age-restricted:
Settings > YouTube access > Use cookies from browser > Firefox (or Chrome/Edge with that browser closed).

Files are saved to your Downloads folder by default (change it in Settings).
Settings, queue and history live in %APPDATA%\ReelGrab.
