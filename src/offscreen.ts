import type { CaptureResponse, ExtensionMessage } from "./messages";
import { extractChroma, MIN_FRAME_RMS, rootMeanSquare } from "./dsp/chroma";
import { ChordHysteresis, estimateChord, type ChordEstimate } from "./dsp/chord-detection";
import {
  averageChroma,
  estimateKey,
  isConfidentKey,
  KEY_WINDOW_MS,
  MIN_KEY_AUDIO_MS,
  type KeyEstimate,
} from "./dsp/key-detection";

const SILENCE_DELAY_MS = 2200;
const METER_INTERVAL_MS = 120;
const FFT_SIZE = 8192;

let activeTabId: number | undefined;
let mediaStream: MediaStream | undefined;
let audioContext: AudioContext | undefined;
let meterInterval: number | undefined;
let silentSince: number | undefined;
let chromaHistory: Array<{ time: number; chroma: number[] }> = [];
const chordHysteresis = new ChordHysteresis();
let captureOperation = Promise.resolve();

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type === "QUERY_CAPTURE") {
    sendResponse({ ok: true, running: Boolean(mediaStream), tabId: activeTabId });
    return;
  }

  if (message.type === "RESET_ANALYSIS") {
    void enqueueCaptureOperation(async () => {
      if (activeTabId === message.tabId) {
        await resetAnalysis(message.tabId);
      }
    })
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => {
        console.error("Could not reset key analysis:", error);
        sendResponse({ ok: false, error: String(error) });
      });
    return true;
  }

  if (message.type === "START_CAPTURE") {
    enqueueCaptureOperation(async () => {
      await startCapture(message.tabId, message.streamId);
    })
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => {
        const detail = error instanceof Error ? error.message : String(error);
        console.error("Could not start audio capture:", detail);
        sendResponse({ ok: false, error: detail });
      });
    return true;
  }

  if (message.type === "STOP_CAPTURE") {
    enqueueCaptureOperation(async () => {
      await stopCapture(message.tabId);
    })
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => {
        console.error("Could not stop audio capture:", error);
        sendResponse({ ok: false, error: String(error) });
      });
    return true;
  }
});

function enqueueCaptureOperation(operation: () => Promise<void>): Promise<void> {
  const result = captureOperation.then(operation, operation);
  captureOperation = result.catch((error: unknown) => {
    console.error("Audio capture operation failed:", error);
  });
  return result;
}

async function startCapture(tabId: number, streamId: string): Promise<void> {
  await stopCapture();
  activeTabId = tabId;

  try {
    const constraints = {
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId,
        },
      },
      video: false,
    } as unknown as MediaStreamConstraints;

    mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(mediaStream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = FFT_SIZE;

    source.connect(analyser);
    analyser.connect(audioContext.destination);
    await audioContext.resume();
    const sampleRate = audioContext.sampleRate;

    for (const track of mediaStream.getTracks()) {
      track.addEventListener("ended", () => {
        void enqueueCaptureOperation(() => stopCapture(tabId));
      });
    }

    silentSince = undefined;
    chromaHistory = [];
    chordHysteresis.reset();
    meterInterval = window.setInterval(() => {
      void updateMeter(analyser, sampleRate, tabId);
    }, METER_INTERVAL_MS);
    await notifyTab(tabId, { type: "CAPTURE_STATUS", status: "running" });
  } catch (error) {
    await releaseAudioResources();
    activeTabId = undefined;
    throw error;
  }
}

async function stopCapture(tabId?: number): Promise<void> {
  if (typeof tabId === "number" && activeTabId !== tabId) {
    return;
  }

  const stoppedTabId = activeTabId;
  activeTabId = undefined;
  silentSince = undefined;
  chromaHistory = [];
  chordHysteresis.reset();
  await releaseAudioResources();

  if (typeof stoppedTabId === "number") {
    await notifyTab(stoppedTabId, { type: "CAPTURE_STATUS", status: "stopped" });
  }
}

async function resetAnalysis(tabId: number): Promise<void> {
  chromaHistory = [];
  chordHysteresis.reset();
  await notifyTab(tabId, { type: "KEY_UPDATE", key: null });
  await notifyTab(tabId, { type: "CHORD_UPDATE", chord: null });
}

async function releaseAudioResources(): Promise<void> {
  if (typeof meterInterval === "number") {
    window.clearInterval(meterInterval);
    meterInterval = undefined;
  }

  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = undefined;
  }

  if (audioContext) {
    const contextToClose = audioContext;
    audioContext = undefined;
    if (contextToClose.state !== "closed") {
      await contextToClose.close();
    }
  }
}

async function updateMeter(analyser: AnalyserNode, sampleRate: number, tabId: number): Promise<void> {
  if (activeTabId !== tabId) {
    return;
  }

  const samples = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(samples);
  const rms = rootMeanSquare(samples);
  const chroma = extractChroma(samples, sampleRate);
  const now = Date.now();
  if (rms < MIN_FRAME_RMS) {
    silentSince ??= now;
  } else {
    silentSince = undefined;
  }

  if (chroma) {
    chromaHistory.push({ time: now, chroma });
  }
  const oldestTime = now - KEY_WINDOW_MS;
  chromaHistory = chromaHistory.filter((frame) => frame.time >= oldestTime);
  const average = averageChroma(chromaHistory.map((frame) => frame.chroma));
  const key = chromaHistory.length * METER_INTERVAL_MS >= MIN_KEY_AUDIO_MS && average
    ? estimateKey(average)
    : null;
  const confidentKey: KeyEstimate | null = key && isConfidentKey(key) ? key : null;
  const chordCandidate = chroma ? estimateChord(chroma, confidentKey) : null;
  const chord: ChordEstimate | null = chordHysteresis.update(chordCandidate);

  const silent = typeof silentSince === "number" && now - silentSince >= SILENCE_DELAY_MS;
  await notifyTab(tabId, {
    type: "METER_UPDATE",
    level: Math.min(1, rms * 3),
    silent,
    chroma,
    key: confidentKey,
    chord,
  });
}

async function notifyTab(tabId: number, message: ExtensionMessage): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    console.warn(`Could not notify tab ${tabId}:`, error);
  }
}
