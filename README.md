# Chordify audio meter

A Manifest V3 Chrome extension that captures audio from the active YouTube or Spotify tab and displays the current chord, previous two chords, estimated major/minor key, match confidence, and volume meter. The Shadow DOM overlay starts at the bottom-right, can be dragged or positioned at any corner, collapsed, or closed. It moves into the active fullscreen element so it remains visible during YouTube fullscreen. Closing hides it; click the extension toolbar icon to show it again (the toolbar click also toggles capture).

Chord estimation compares chroma against major, minor, dominant 7, major 7, minor 7, sixth, minor sixth, suspended (sus2/sus4), diminished, augmented, diminished 7, half-diminished 7, minor-major 7, 7sus4, altered dominant 7 (7b5/7#5), add9, minor add9, and dominant/major/minor 9th templates, with a small key-fit bonus, low-note bass tie-breaking, and temporal hysteresis. The **Settings** panel controls the corner position, whether seventh-chord suffixes are shown, and the optional 12-bin chroma debug view (hidden by default). Preferences are saved locally with `chrome.storage`. Key estimation averages chroma over a rolling 20-second window and uses Krumhansl-Schmuckler profile correlation for major and minor keys plus Dorian, Phrygian, Lydian, Mixolydian, Locrian, harmonic minor, and melodic minor modes; it waits for at least 5 seconds of audible frames and a confident match. Audio is processed locally. Song changes reset key and chord history without hiding the overlay.

## Build and load

1. Use Chrome 116 or later and install Node.js 18 or later, then run `npm install` in this folder.
2. Run `npm run build`. The unpacked extension is generated in `dist`.
3. Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**.
4. Select this project's `dist` folder.


Run `npm test` to test chroma extraction, key estimation, chord matching, and song-change detection against synthesized notes, scales, modes, progressions, and chord qualities in several keys, plus near-silent and low-confidence input.

## Test

1. Open a YouTube video or Spotify Web Player tab and start playback.
2. Click the extension's toolbar icon to start capture. The overlay shows the current chord, recent chord history, key estimate, match confidence, and live audio level.
3. Drag the header to reposition the overlay, or open **Settings** to choose a corner and adjust chord labels or chroma debug visibility. Use the minus button to collapse, the × button to close, and click the toolbar icon to reopen.
4. Click the toolbar icon again to stop; the meter returns to idle. Closing the tab also stops capture and releases the audio stream and context.
5. If the meter remains at zero, check that playback is active and audible. Spotify may deliver silence because its Web Player uses DRM; the overlay will report that no audio is detected and explain this possibility.
6. The key stays at **detecting…** until enough audible material produces a confident estimate. The rolling estimate updates as playback changes. Changing YouTube videos (including in-page navigation) or the Spotify track resets its history while leaving the overlay visible.


<img width="976" height="639" alt="image" src="https://github.com/user-attachments/assets/212bbc01-a341-4cd8-9da6-11acee56818e" />
<img width="863" height="615" alt="image" src="https://github.com/user-attachments/assets/43dafa4e-7189-48f0-ad82-29bee6df8ec5" />

## Capture diagnostics

After rebuilding, reload the extension in `chrome://extensions` and refresh the Spotify tab so it gets the updated content script. Click the toolbar icon once and check the overlay for **Capturing audio**. If startup fails, the overlay reports the specific error or timeout instead of staying on the starting message. For detailed stage logs, open the extension's **Service worker** inspector from `chrome://extensions`; inspect the offscreen document from `chrome://inspect/#extensions` for its `getUserMedia`, `AudioContext`, and first-analysis logs. If the level is zero and the overlay reports silence, Spotify DRM may be preventing audio capture.
