import type { ChordEstimate } from "./dsp/chord-detection";
import type { KeyEstimate } from "./dsp/key-detection";
import type { ExtensionMessage } from "./messages";

type Corner = "bottom-right" | "bottom-left" | "top-right" | "top-left";
type OverlayPosition =
  | { mode: "corner"; corner: Corner }
  | { mode: "custom"; left: number; top: number };

const CORNERS: Corner[] = ["bottom-right", "bottom-left", "top-right", "top-left"];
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
      width: 270px;
      box-sizing: border-box;
      padding: 12px;
      border: 1px solid rgba(255,255,255,.18);
      border-radius: 10px;
      background: #17191f;
      color: #f5f6fa;
      box-shadow: 0 4px 18px rgba(0,0,0,.35);
      font: 13px/1.4 system-ui, sans-serif;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin: -2px -2px 8px;
      cursor: move;
      touch-action: none;
      user-select: none;
    }
    .heading { font-size: 14px; font-weight: 650; }
    .actions { display: flex; gap: 4px; }
    button, select, input { font: inherit; }
    button {
      border: 1px solid #454956;
      border-radius: 5px;
      padding: 3px 6px;
      background: #252831;
      color: inherit;
      cursor: pointer;
    }
    button:hover { background: #353944; }
    .status { min-height: 18px; color: #c9ced8; overflow-wrap: anywhere; }
    .key { margin-top: 6px; color: #d7dbe4; }
    .chord-block { margin-top: 8px; }
    .eyebrow { color: #aab1bf; font-size: 10px; text-transform: uppercase; letter-spacing: .06em; }
    .chord {
      display: block;
      min-height: 40px;
      font-size: 32px;
      line-height: 1.2;
      font-weight: 750;
    }
    .previous { margin-top: 3px; color: #aab1bf; font-size: 11px; }
    .previous-chords { color: #e0e3e9; }
    .confidence { margin-top: 8px; color: #c9ced8; font-size: 11px; }
    .confidence-track, .meter {
      height: 7px;
      margin-top: 4px;
      overflow: hidden;
      border-radius: 999px;
      background: #353944;
    }
    .confidence-level {
      width: 0;
      height: 100%;
      border-radius: inherit;
      background: #64a9ff;
      transition: width 120ms linear;
    }
    .meter { margin-top: 10px; }
    .level {
      width: 0;
      height: 100%;
      border-radius: inherit;
      background: linear-gradient(90deg, #39d98a, #f3d54e);
      transition: width 100ms linear;
    }
    .hint { margin-top: 5px; color: #f3d54e; }
    .settings {
      display: grid;
      gap: 9px;
      margin-top: 10px;
      padding-top: 9px;
      border-top: 1px solid #353944;
    }
    .setting-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .setting-row select { max-width: 145px; }
    .setting-check { display: flex; align-items: center; gap: 7px; }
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
    <header class="header">
      <div class="heading">Chordify</div>
      <div class="actions">
        <button class="settings-toggle" type="button" aria-expanded="false">Settings</button>
        <button class="collapse-toggle" type="button" aria-label="Collapse overlay" aria-expanded="true">−</button>
        <button class="close" type="button" aria-label="Close overlay">×</button>
      </div>
    </header>
    <div class="panel-body">
      <div class="status">Click the extension icon to start.</div>
      <div class="key">Key: detecting…</div>
      <div class="chord-block">
        <span class="eyebrow">Current chord</span>
        <strong class="chord">-</strong>
      </div>
      <div class="previous">
        Previous: <span class="previous-chords">- · -</span>
      </div>
      <div class="confidence">
        <div class="confidence-label">Match confidence: -</div>
        <div class="confidence-track" aria-hidden="true">
          <div class="confidence-level"></div>
        </div>
      </div>
      <div class="meter" role="meter" aria-label="Audio level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div class="level"></div>
      </div>
      <div class="hint"></div>
      <div class="settings" hidden>
        <label class="setting-row">
          <span>Position</span>
          <select class="position-setting" aria-label="Overlay position">
            <option value="bottom-right">Bottom right</option>
            <option value="bottom-left">Bottom left</option>
            <option value="top-right">Top right</option>
            <option value="top-left">Top left</option>
            <option value="custom" disabled>Custom (drag to move)</option>
          </select>
        </label>
        <label class="setting-check">
          <input class="sevenths-setting" type="checkbox" checked />
          <span>Show 7th chords</span>
        </label>
        <label class="setting-check">
          <input class="chroma-setting" type="checkbox" />
          <span>Show chroma debug view</span>
        </label>
      </div>
      <div class="chroma" aria-label="12-bin chroma"></div>
    </div>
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

const headerElement = shadow.querySelector<HTMLElement>(".header");
const bodyElement = shadow.querySelector<HTMLElement>(".panel-body");
const statusElement = shadow.querySelector<HTMLElement>(".status");
const levelElement = shadow.querySelector<HTMLElement>(".level");
const meterElement = shadow.querySelector<HTMLElement>(".meter");
const hintElement = shadow.querySelector<HTMLElement>(".hint");
const keyElement = shadow.querySelector<HTMLElement>(".key");
const chordElement = shadow.querySelector<HTMLElement>(".chord");
const previousElement = shadow.querySelector<HTMLElement>(".previous-chords");
const confidenceLabel = shadow.querySelector<HTMLElement>(".confidence-label");
const confidenceLevel = shadow.querySelector<HTMLElement>(".confidence-level");
const settingsPanel = shadow.querySelector<HTMLElement>(".settings");
const settingsToggle = shadow.querySelector<HTMLButtonElement>(".settings-toggle");
const collapseToggle = shadow.querySelector<HTMLButtonElement>(".collapse-toggle");
const closeButton = shadow.querySelector<HTMLButtonElement>(".close");
const positionSetting = shadow.querySelector<HTMLSelectElement>(".position-setting");
const seventhsSetting = shadow.querySelector<HTMLInputElement>(".sevenths-setting");
const chromaSetting = shadow.querySelector<HTMLInputElement>(".chroma-setting");
const chromaBars = Array.from(shadow.querySelectorAll<HTMLElement>(".chroma-bar"));

let overlayPosition: OverlayPosition = { mode: "corner", corner: "bottom-right" };
let showSeventhChords = true;
let showChroma = false;
let visibleChord: ChordEstimate | null = null;
let lastDetectedChord: ChordEstimate | null = null;
let previousChords: ChordEstimate[] = [];
let dragState: { pointerId: number; offsetX: number; offsetY: number } | null = null;
let collapsed = false;
let hasLoggedFirstMeterUpdate = false;

void loadPreferences().catch((error: unknown) => {
  console.error("Could not load overlay preferences:", error);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  if (changes.overlayPosition && isOverlayPosition(changes.overlayPosition.newValue)) {
    overlayPosition = changes.overlayPosition.newValue;
    applyPosition();
  }
  if (changes.showSeventhChords && typeof changes.showSeventhChords.newValue === "boolean") {
    showSeventhChords = changes.showSeventhChords.newValue;
    if (seventhsSetting) {
      seventhsSetting.checked = showSeventhChords;
    }
    renderChordHistory();
  }
  if (changes.showChroma && typeof changes.showChroma.newValue === "boolean") {
    showChroma = changes.showChroma.newValue;
    applyChromaVisibility();
  }
});

headerElement?.addEventListener("pointerdown", (event) => {
  if (event.target instanceof Element && event.target.closest("button, select, input, label")) {
    return;
  }

  const bounds = host.getBoundingClientRect();
  dragState = {
    pointerId: event.pointerId,
    offsetX: event.clientX - bounds.left,
    offsetY: event.clientY - bounds.top,
  };
  headerElement.setPointerCapture(event.pointerId);
  event.preventDefault();
});

headerElement?.addEventListener("pointermove", (event) => {
  if (!dragState || dragState.pointerId !== event.pointerId) {
    return;
  }

  overlayPosition = {
    mode: "custom",
    left: event.clientX - dragState.offsetX,
    top: event.clientY - dragState.offsetY,
  };
  clampCustomPosition();
  applyPosition();
});

const finishDragging = (event: PointerEvent): void => {
  if (!dragState || dragState.pointerId !== event.pointerId) {
    return;
  }

  dragState = null;
  void savePreference("overlayPosition", overlayPosition);
};

headerElement?.addEventListener("pointerup", finishDragging);
headerElement?.addEventListener("pointercancel", finishDragging);

settingsToggle?.addEventListener("click", () => {
  if (!settingsPanel || !settingsToggle) {
    return;
  }
  settingsPanel.hidden = !settingsPanel.hidden;
  settingsToggle.setAttribute("aria-expanded", String(!settingsPanel.hidden));
});

collapseToggle?.addEventListener("click", () => {
  if (!bodyElement || !collapseToggle) {
    return;
  }
  collapsed = !collapsed;
  bodyElement.hidden = collapsed;
  collapseToggle.textContent = collapsed ? "+" : "−";
  collapseToggle.setAttribute("aria-label", collapsed ? "Expand overlay" : "Collapse overlay");
  collapseToggle.setAttribute("aria-expanded", String(!collapsed));
});

closeButton?.addEventListener("click", () => {
  host.style.display = "none";
});

positionSetting?.addEventListener("change", () => {
  if (!positionSetting || !CORNERS.includes(positionSetting.value as Corner)) {
    return;
  }
  overlayPosition = { mode: "corner", corner: positionSetting.value as Corner };
  applyPosition();
  void savePreference("overlayPosition", overlayPosition);
});

seventhsSetting?.addEventListener("change", () => {
  showSeventhChords = seventhsSetting.checked;
  renderChordHistory();
  void savePreference("showSeventhChords", showSeventhChords);
});

chromaSetting?.addEventListener("change", () => {
  showChroma = chromaSetting.checked;
  applyChromaVisibility();
  void savePreference("showChroma", showChroma);
});

window.addEventListener("resize", () => {
  if (overlayPosition.mode === "custom") {
    clampCustomPosition();
    applyPosition();
    void savePreference("overlayPosition", overlayPosition);
  }
});

document.addEventListener("fullscreenchange", mountHostForFullscreen);
mountHostForFullscreen();
applyChromaVisibility();

chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
  if (message.type === "SHOW_OVERLAY") {
    console.info("[Chordify content] Showing overlay after toolbar action.");
    host.style.display = "";
  }

  if (message.type === "CAPTURE_STATUS") {
    console.info("[Chordify content] Capture status update", {
      status: message.status,
      detail: message.detail,
    });
    if (message.status === "error") {
      console.error("[Chordify content] Capture error displayed:", message.detail);
    }
    if (message.status === "starting") {
      hasLoggedFirstMeterUpdate = false;
    }
    if (statusElement) {
      statusElement.textContent = statusText(message.status, message.detail);
    }
    if (message.status !== "running") {
      if (levelElement && meterElement) {
        levelElement.style.width = "0%";
        meterElement.setAttribute("aria-valuenow", "0");
      }
      if (hintElement) {
        hintElement.textContent = "";
      }
      updateChroma(null);
      resetSongDisplay();
    }
  }

  if (message.type === "METER_UPDATE") {
    if (!hasLoggedFirstMeterUpdate) {
      hasLoggedFirstMeterUpdate = true;
      console.info("[Chordify content] First audio analysis update received", {
        level: message.level,
        silent: message.silent,
        hasChroma: message.chroma !== null,
        key: message.key ? `${message.key.tonic} ${message.key.mode}` : "detecting",
        chord: message.chord?.label ?? "-",
      });
    }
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

  if (message.type === "SONG_RESET") {
    updateKey(null);
    resetSongDisplay();
  }
});

let currentSongId = getSongId();

document.addEventListener("yt-navigate-finish", checkForSongChange);
window.addEventListener("popstate", checkForSongChange);
window.addEventListener("hashchange", checkForSongChange);
window.setInterval(checkForSongChange, 1000);

async function loadPreferences(): Promise<void> {
  const stored = await chrome.storage.local.get([
    "overlayPosition",
    "showSeventhChords",
    "showChroma",
  ]);
  if (isOverlayPosition(stored.overlayPosition)) {
    overlayPosition = stored.overlayPosition;
  }
  if (typeof stored.showSeventhChords === "boolean") {
    showSeventhChords = stored.showSeventhChords;
  }
  if (typeof stored.showChroma === "boolean") {
    showChroma = stored.showChroma;
  }

  if (seventhsSetting) {
    seventhsSetting.checked = showSeventhChords;
  }
  if (chromaSetting) {
    chromaSetting.checked = showChroma;
  }
  applyPosition();
  applyChromaVisibility();
  renderChordHistory();
}

function isOverlayPosition(value: unknown): value is OverlayPosition {
  if (typeof value !== "object" || value === null || !("mode" in value)) {
    return false;
  }
  if (value.mode === "corner") {
    return "corner" in value && typeof value.corner === "string" && CORNERS.includes(value.corner as Corner);
  }
  return value.mode === "custom" &&
    "left" in value &&
    "top" in value &&
    typeof value.left === "number" &&
    Number.isFinite(value.left) &&
    typeof value.top === "number" &&
    Number.isFinite(value.top);
}

function applyPosition(): void {
  host.style.left = "";
  host.style.top = "";
  host.style.right = "";
  host.style.bottom = "";

  if (overlayPosition.mode === "custom") {
    clampCustomPosition();
    host.style.left = `${overlayPosition.left}px`;
    host.style.top = `${overlayPosition.top}px`;
    if (positionSetting) {
      positionSetting.value = "custom";
    }
    return;
  }

  if (overlayPosition.corner.includes("left")) {
    host.style.left = "16px";
  } else {
    host.style.right = "16px";
  }
  if (overlayPosition.corner.startsWith("top")) {
    host.style.top = "16px";
  } else {
    host.style.bottom = "16px";
  }
  if (positionSetting) {
    positionSetting.value = overlayPosition.corner;
  }
}

function clampCustomPosition(): void {
  if (overlayPosition.mode !== "custom") {
    return;
  }
  const maxLeft = Math.max(0, window.innerWidth - host.offsetWidth);
  const maxTop = Math.max(0, window.innerHeight - host.offsetHeight);
  overlayPosition.left = Math.min(maxLeft, Math.max(0, overlayPosition.left));
  overlayPosition.top = Math.min(maxTop, Math.max(0, overlayPosition.top));
}

function applyChromaVisibility(): void {
  if (chromaElement) {
    chromaElement.style.display = showChroma ? "grid" : "none";
  }
  if (chromaSetting) {
    chromaSetting.checked = showChroma;
  }
}

async function savePreference(key: string, value: unknown): Promise<void> {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch (error) {
    console.error(`Could not save overlay preference "${key}":`, error);
  }
}

function mountHostForFullscreen(): void {
  const fullscreenElement = document.fullscreenElement;
  if (!fullscreenElement) {
    document.documentElement.append(host);
    return;
  }

  const mountPoint =
    fullscreenElement instanceof HTMLVideoElement || fullscreenElement instanceof HTMLCanvasElement
      ? fullscreenElement.parentElement
      : fullscreenElement;
  (mountPoint ?? document.documentElement).append(host);
}

function updateKey(key: KeyEstimate | null): void {
  if (keyElement) {
    keyElement.textContent = key
      ? `Key: ${key.tonic} ${key.mode}`
      : "Key: detecting…";
  }
}

function updateChord(chord: ChordEstimate | null): void {
  visibleChord = chord;
  if (chord && chord.label !== lastDetectedChord?.label) {
    if (lastDetectedChord) {
      previousChords = [lastDetectedChord, ...previousChords].slice(0, 2);
    }
    lastDetectedChord = chord;
  } else if (chord) {
    lastDetectedChord = chord;
  }
  renderChordHistory();
}

function renderChordHistory(): void {
  if (chordElement) {
    chordElement.textContent = visibleChord ? formatChord(visibleChord) : "-";
  }
  if (previousElement) {
    previousElement.textContent = [
      previousChords[0] ? formatChord(previousChords[0]) : "-",
      previousChords[1] ? formatChord(previousChords[1]) : "-",
    ].join(" · ");
  }

  const confidence = visibleChord ? Math.round(visibleChord.similarity * 100) : null;
  if (confidenceLabel) {
    confidenceLabel.textContent = confidence === null
      ? "Match confidence: -"
      : `Match confidence: ${confidence}%`;
  }
  if (confidenceLevel) {
    confidenceLevel.style.width = `${confidence ?? 0}%`;
  }
}

function formatChord(chord: ChordEstimate): string {
  if (showSeventhChords) {
    return chord.label;
  }
  switch (chord.quality) {
    case "dominant7":
    case "major7":
      return chord.root;
    case "minor7":
      return `${chord.root}m`;
    default:
      return chord.label;
  }
}

function resetSongDisplay(): void {
  visibleChord = null;
  lastDetectedChord = null;
  previousChords = [];
  renderChordHistory();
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
