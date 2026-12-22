# ReelGrab changelog

## 1.3.1
- **Browser extension:** the ReelGrab button on YouTube pages is gone. The extension now only works from its toolbar button (and the right-click menu), so it never adds anything to the sites you visit. Brave, Chrome and Edge pick up the change by themselves. Firefox needs the new add-on file signed once (extension 1.1.0).

## 1.3.0
- **New look.** Tabs at the top, a big link box, and your queue as a grid of thumbnails with progress drawn right on the picture. Hover a finished video to play it, open its folder or send it to Convert. New font (Geist).
- **Full bitrate control.** Every file can use Quality (a CRF number), Bitrate (Mbps with a slider, peak, CBR and 2-pass) or File size (8 to 100 MB or any size you type). Audio bitrate, WAV bit depth and image quality are adjustable too.
- **Convert page redesign.** Files as thumbnails, one-click formats, and a settings panel that edits every selected file at once (Ctrl or Shift to select several). New "Crop to" option for 9:16, 1:1, 4:5 and more.
- **Your own presets.** Save any setup with "Save preset". It shows up as a one-click chip on the Convert page and in the download window. Rename or delete them in Settings > Converter.
- **Download part of a video.** Set a start and end time in the download window and only that range is downloaded.
- **Download, then convert.** Pick a preset in the download window and ReelGrab converts the file as soon as it finishes, keeping or deleting the original.
- **Browser extension for Brave, Firefox, Chrome and Edge.** A ReelGrab button under YouTube videos and Shorts, a right-click "Download with ReelGrab", a toolbar button and Quick download with your defaults. Install and uninstall from Settings > Browser extension.
- Settings reorganized into sections.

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
