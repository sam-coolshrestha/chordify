# ONKAI

ONKAI is an intelligent music analysis extension that detects chords, musical keys and harmony in real time. It captures audio locally from the active YouTube or Spotify tab and displays the current chord, previous two chords, estimated key, match confidence, and volume meter. No audio is sent to a backend.

Features include real-time chord and key estimates, recent chord history, capture confidence and an optional chroma debug view. The minimal overlay is draggable, collapsible, can be closed and reopened from the toolbar, and remains visible in fullscreen. Settings save locally and control overlay position, 7th-chord labels, and the chroma view. Song changes reset the analysis history without hiding the overlay. Spotify DRM may prevent audio capture.

Chord estimation compares chroma against major, minor, dominant 7, major 7, minor 7, sixth, minor sixth, suspended, diminished, augmented, and extended-chord templates. Key-compatible chords receive a small ranking bonus but out-of-key chords remain eligible. Key estimation uses Krumhansl-Schmuckler profiles across major, minor, and additional modes. All audio analysis runs on-device.

## Build and load

1. Use Chrome 116 or later and Node.js 18 or later. In the project folder, run `npm install`.
2. Run `npm run build` to generate the unpacked extension in `dist`.
3. Open `chrome://extensions` and enable **Developer mode**.
4. Choose **Load unpacked** and select the `dist` folder. The extension appears as **ONKAI**.


Run `npm test` to test chroma extraction, key estimation, chord matching, and song-change detection against synthesized notes, scales, modes, progressions, and chord qualities in several keys, plus near-silent and low-confidence input.

## Test

1. Open a YouTube video or Spotify Web Player tab and start playback.
2. Click the **ONKAI** toolbar icon to start capture. The overlay shows the current chord, recent chord history, key estimate, match confidence, and live audio level.
3. Drag the header to reposition the overlay, or open **Settings** to choose a corner and adjust chord labels or chroma debug visibility. Use the minus button to collapse, the × button to close, and click the ONKAI toolbar icon to reopen.
4. Click the toolbar icon again to stop; the meter returns to idle. Closing the tab also stops capture and releases the audio stream and context.
5. If the meter remains at zero, check that playback is active and audible. Spotify may deliver silence because its Web Player uses DRM; the overlay will report that no audio is detected and explain this possibility.
6. The key stays at **detecting…** until enough audible material produces a confident estimate. The rolling estimate updates as playback changes. Changing YouTube videos (including in-page navigation) or the Spotify track resets its history while leaving the overlay visible.


## Capture diagnostics

After rebuilding, reload ONKAI in `chrome://extensions` and refresh the Spotify tab so it gets the updated content script. Click the toolbar icon once and check the overlay for **Capturing audio**. If startup fails, the overlay reports the specific error or timeout instead of staying on the starting message. For detailed stage logs, open the extension's **Service worker** inspector from `chrome://extensions`; inspect the offscreen document from `chrome://inspect/#extensions` for its `getUserMedia`, `AudioContext`, and first-analysis logs. If the level is zero and the overlay reports silence, Spotify DRM may be preventing audio capture.
