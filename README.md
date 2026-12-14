# Chordify audio meter

A Manifest V3 Chrome extension that captures audio from the active YouTube or Spotify tab and displays a live volume meter and 12-bin chroma debug view. Audio is processed locally; key and chord detection are not included.

## Build and load

1. Use Chrome 116 or later and install Node.js 18 or later, then run `npm install` in this folder.
2. Run `npm run build`. The unpacked extension is generated in `dist`.
3. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
4. Select this project's `dist` folder.

Run `npm test` to test chroma extraction against synthesized notes and chords, plus near-silent input.

## Test

1. Open a YouTube video or Spotify Web Player tab and start playback.
2. Click the extension's toolbar icon to start capture. The corner overlay should show the live audio level.
3. Click the toolbar icon again to stop; the meter returns to idle. Closing the tab also stops capture and releases the audio stream and context.
4. If the meter remains at zero, check that playback is active and audible. Spotify may deliver silence because its Web Player uses DRM; the overlay will report that no audio is detected and explain this possibility.
