# ReelGrab changelog

## 1.2.2
- **Subtitles can't break a download any more.** The video downloads first, then subtitles are fetched in their own step and added to it. If YouTube refuses them, you still get the video with a note saying why.
- Subtitle files are named cleanly (Title.en.srt), and embedded tracks are tagged with their language.
- **Taskbar icon:** uses the new orange icon instead of the old cached one.

## 1.2.1
- **Subtitles:** the list only shows tracks the video really has, and starts on Off. Auto captions use the original track, so they no longer hang. A download that stops responding now ends with a clear message instead of spinning forever.
- **Target size:** new 20 MB option, an Off button, and a Custom field to type any size.
- **Rotate and flip show in the preview**, with the crop box following the result.
- **New orange icon** that matches the app, a proper Windows taskbar icon, and a Start menu entry (search "ReelGrab").

## 1.2.0
- **Updates inside the app.** ReelGrab now checks GitHub for new versions, shows what's new, and installs them in seconds with a restart. No more reinstalling.
- **Preview plays any format.** HEVC (iPhone footage), ProRes, DNxHR, AVI and other files the built-in player can't decode get a fast preview copy, so trimming and cropping always has real playback.
- Smoother scrubbing on large files.

## 1.1.0
- Converter merged into the app: presets, batch queue, GPU encoding, resize, target size, trim and crop editor.
- New design: sidebar, graphite and orange, Plus Jakarta Sans.

## 1.0.0
- First release: downloader with quality picker up to 8K, playlists, audio-only, subtitles, queue and history.
