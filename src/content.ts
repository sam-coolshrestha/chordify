import type { KeyEstimate } from "./dsp/key-detection";
import type { ChordEstimate } from "./dsp/chord-detection";
import type { ExtensionMessage } from "./messages";

const host = document.createElement("div");
host.id = "chordify-audio-meter";
host.style.position = "fixed";
host.style.right = "16px";
host.style.bottom = "16px";
host.style.zIndex = "2147483647";
document.documentElement.append(host);

const shadow = host.attachShadow({ mode: "closed" });
shadow.innerHTML = `
  <style>
    :host { all: initial; }
    .panel {
      width: 220px;
      box-sizing: border-box;
      padding: 12px;
      border: 1px solid rgba(255,255,255,.18);
      border-radius: 10px;
      background: #17191f;
      color: #f5f6fa;
      box-shadow: 0 4px 18px rgba(0,0,0,.35);
      font: 13px/1.4 system-ui, sans-serif;
    }
    .heading { margin-bottom: 8px; font-size: 14px; font-weight: 650; }
    .status { min-height: 18px; color: #c9ced8; }
    .meter {
      height: 8px;
      margin: 8px 0 5px;
      overflow: hidden;
      border-radius: 999px;
      background: #353944;
    }
    .level {
      width: 0;
      height: 100%;
      border-radius: inherit;
      background: linear-gradient(90deg, #39d98a, #f3d54e);
      transition: width 100ms linear;
    }
    .hint { color: #f3d54e; }
    .key { margin-top: 8px; font-size: 15px; font-weight: 650; }
    .chord { margin-top: 3px; font-size: 14px; }
    .chroma {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 3px;
      height: 66px;
      margin-top: 12px;
      align-items: end;
    }
    .chroma-column {
      display: flex;
      height: 100%;
      min-width: 0;
      flex-direction: column;
      justify-content: end;
      align-items: center;
      gap: 4px;
    }
    .chroma-bar {
      width: 100%;
      height: 0%;
      min-height: 1px;
      border-radius: 3px 3px 1px 1px;
      background: #64a9ff;
      transition: height 100ms linear;
    }
    .chroma-label { color: #c9ced8; font-size: 9px; }
  </style>
  <section class="panel" aria-live="polite">
    <div class="heading">Chordify · Audio meter</div>
    <div class="status">Click the extension icon to start.</div>
    <div class="key">Key: detecting…</div>
    <div class="chord">Chord: -</div>
    <div class="meter" role="meter" aria-label="Audio level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="level"></div>
    </div>
    <div class="hint"></div>
    <div class="chroma" aria-label="12-bin chroma"></div>
  </section>
`;

const PITCH_CLASSES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const chromaElement = shadow.querySelector<HTMLElement>(".chroma");
if (chromaElement) {
  chromaElement.innerHTML = PITCH_CLASSES.map(
    (pitchClass, index) => `
      <div class="chroma-column" title="${pitchClass}">
        <div class="chroma-bar" data-bin="${index}"></div>
        <span class="chroma-label">${pitchClass}</span>
      </div>
    `,
  ).join("");
}

const statusElement = shadow.querySelector<HTMLElement>(".status");
const levelElement = shadow.querySelector<HTMLElement>(".level");
const meterElement = shadow.querySelector<HTMLElement>(".meter");
const hintElement = shadow.querySelector<HTMLElement>(".hint");
const keyElement = shadow.querySelector<HTMLElement>(".key");
const chordElement = shadow.querySelector<HTMLElement>(".chord");
const chromaBars = Array.from(shadow.querySelectorAll<HTMLElement>(".chroma-bar"));

chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
  if (message.type === "CAPTURE_STATUS") {
    if (statusElement) {
      statusElement.textContent = statusText(message.status, message.detail);
    }
    if (message.status !== "running" && levelElement && meterElement) {
      levelElement.style.width = "0%";
      meterElement.setAttribute("aria-valuenow", "0");
    }
    if (message.status !== "running" && hintElement) {
      hintElement.textContent = "";
    }
    if (message.status !== "running") {
      updateChroma(null);
    }
    if (message.status !== "running" && keyElement) {
      keyElement.textContent = "Key: detecting…";
    }
    if (message.status !== "running") {
      updateChord(null);
    }
  }

  if (message.type === "METER_UPDATE") {
    const percent = Math.round(message.level * 100);
    if (levelElement && meterElement && statusElement && hintElement) {
      levelElement.style.width = `${percent}%`;
      meterElement.setAttribute("aria-valuenow", String(percent));
      statusElement.textContent = `Capturing audio · ${percent}%`;
      hintElement.textContent = message.silent
        ? "No audio detected. Spotify may block capture because of DRM."
        : "";
    }
    updateChroma(message.chroma);
    updateKey(message.key);
    updateChord(message.chord);
  }

  if (message.type === "KEY_UPDATE") {
    updateKey(message.key);
  }

  if (message.type === "CHORD_UPDATE") {
    updateChord(message.chord);
  }
});

let currentSongId = getSongId();

document.addEventListener("yt-navigate-finish", checkForSongChange);
window.addEventListener("popstate", checkForSongChange);
window.addEventListener("hashchange", checkForSongChange);
window.setInterval(checkForSongChange, 1000);

function checkForSongChange(): void {
  const nextSongId = getSongId();
  if (!nextSongId) {
    return;
  }

  if (currentSongId && nextSongId !== currentSongId) {
    void chrome.runtime.sendMessage({ type: "SONG_CHANGED", songId: nextSongId }).catch((error: unknown) => {
      console.warn("Could not reset key detection after song navigation:", error);
    });
  }

  currentSongId = nextSongId;
}

function getSongId(): string | null {
  const url = new URL(location.href);
  if (url.hostname === "www.youtube.com") {
    const videoId =
      url.searchParams.get("v") ??
      url.pathname.match(/^\/(?:shorts|live|embed)\/([^/?]+)/)?.[1];
    return videoId ? `youtube:${videoId}` : `youtube:${url.pathname}`;
  }

  const player = document.querySelector<HTMLElement>('[data-testid="now-playing-widget"]');
  const trackLinks = player?.querySelectorAll<HTMLAnchorElement>('a[href*="/track/"]');
  for (const link of trackLinks ?? []) {
    const trackId = link.href.match(/\/track\/([^/?#]+)/)?.[1];
    if (trackId) {
      return `spotify:${trackId}`;
    }
  }

  const routeTrackId = url.pathname.match(/\/track\/([^/?#]+)/)?.[1];
  return routeTrackId ? `spotify:${routeTrackId}` : null;
}

function updateKey(key: KeyEstimate | null): void {
  if (keyElement) {
    keyElement.textContent = key
      ? `Key: ${key.tonic} ${key.mode}`
      : "Key: detecting…";
  }
}

function updateChord(chord: ChordEstimate | null): void {
  if (chordElement) {
    chordElement.textContent = `Chord: ${chord?.label ?? "-"}`;
  }
}

function updateChroma(chroma: number[] | null): void {
  chromaBars.forEach((bar, index) => {
    const value = chroma?.[index] ?? 0;
    bar.style.height = `${Math.round(value * 100)}%`;
    bar.style.opacity = String(value > 0 ? 0.25 + value * 0.75 : 0.25);
    bar.title = `${PITCH_CLASSES[index]}: ${Math.round(value * 100)}%`;
  });
}

function statusText(status: "starting" | "running" | "stopped" | "error", detail?: string): string {
  switch (status) {
    case "starting":
      return "Starting audio capture…";
    case "running":
      return "Capturing audio";
    case "stopped":
      return "Capture stopped.";
    case "error":
      return detail ? `Capture failed: ${detail}` : "Capture failed.";
  }
}
