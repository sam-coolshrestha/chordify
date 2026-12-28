# ONKAI

### Discover the music behind every sound.

**ONKAI**, formerly known as **Chordify**, is a browser-based real-time music analysis extension that listens to audio playing in your browser and identifies musical chords and keys.

Whether you're listening to music on YouTube or Spotify Web Player, ONKAI helps you understand what's happening musically without interrupting your listening experience.

> **Project rename:** This project was previously developed under the name **Chordify** and has now been renamed to **ONKAI**. The new name represents the project's evolving identity while retaining its core purpose: making music theory more accessible through technology.

---

## Features

- **Real-Time Chord Detection:** Identify the currently playing musical chord.
- **Chord History:** Keep track of the current chord and the previous two detected chords.
- **Musical Key Detection:** Estimate the song's musical key, including major and minor modes.
- **Extended Chord Recognition:** Support for chord types such as seventh, diminished, augmented, suspended, sixth and ninth chords.
- **Multiple Musical Modes:** Explore modes including Dorian, Phrygian, Lydian, Mixolydian and Locrian.
- **Confidence Estimation:** View the system's estimated confidence in its chord detection.
- **Volume Meter:** Monitor the audio level in real time.
- **Interactive Overlay:** Drag the overlay, position it in different corners, collapse it or close it.
- **Browser Integration:** Designed to work with YouTube and Spotify Web Player.

## Tech Stack

| Technology | Purpose |
|---|---|
| TypeScript | Application logic |
| Vite | Development and build tooling |
| Chrome Extensions Manifest V3 | Browser extension architecture |
| Web Audio API | Audio capture and analysis |
| HTML & CSS | User interface |

## Getting Started

### Prerequisites

- Node.js and npm
- Google Chrome or a Chromium-based browser
- Git

### 1. Clone the repository

```bash
git clone https://github.com/sam-coolshrestha/chordify.git
cd chordify
```

*The repository URL and folder may retain the original Chordify name while the product is branded as ONKAI.*

### 2. Install dependencies

```bash
npm install
```

### 3. Build the extension

```bash
npm run build
```

This generates the production build in the `dist` directory.

### 4. Load ONKAI into Chrome

1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the generated `dist` folder.
5. Open YouTube or Spotify Web Player and start playing music.
6. Launch ONKAI and explore the detected chords and musical information.

## Testing

Run the project's test suite:

```bash
npm test
```

Create a production build:

```bash
npm run build
```
<img width="1671" height="941" alt="image" src="https://github.com/user-attachments/assets/3500cd36-6678-43a7-b2ee-6ffe62315950" />


## How It Works

ONKAI analyses audio playing in the browser and uses audio-processing techniques to estimate the musical information present in the sound.

Its analysis pipeline focuses on:

1. Capturing audio from the active supported browser tab.
2. Processing audio information to identify relevant frequency patterns.
3. Analysing pitch-class information to estimate chords.
4. Estimating the musical key and mode.
5. Displaying the results through an interactive browser overlay.

The detected results are estimates and may vary depending on audio quality, instrumentation, background sounds and musical complexity.

## Project Structure

```text
chordify/
├── public/
├── src/
│   ├── content.ts
│   ├── offscreen.ts
│   └── ...
├── manifest.json
├── package.json
├── package-lock.json
├── vite.config.ts
└── README.md
```

*The structure above is a simplified overview.*

## Project Evolution

| Earlier identity | Current identity |
|---|---|
| Chordify | ONKAI |
| Original project name | New product identity |
| Chord detection | Chord detection and music analysis |

The rename reflects the project's growth and a new direction for its branding. ONKAI continues to build on the original project's goal of helping people understand music through real-time audio analysis.

## Contributing

Contributions, ideas and suggestions are welcome!

1. Fork the repository.
2. Create a feature branch.
3. Make your changes.
4. Run the tests and build.
5. Submit a pull request describing your contribution.

## Roadmap

- Improve chord detection accuracy.
- Enhance musical key and mode estimation.
- Improve support across different musical genres and instruments.
- Refine the user interface and listening experience.
- Explore additional music analysis capabilities.

## License

See the repository's [LICENSE](LICENSE) file for licensing information.

---

**ONKAI — Listen beyond the sound.**

*Previously known as Chordify.*
