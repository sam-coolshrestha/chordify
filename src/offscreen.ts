import type { CaptureResponse, ExtensionMessage, TabUpdateMessage } from "./messages";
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
const GET_USER_MEDIA_TIMEOUT_MS = 12_000;
const AUDIO_CONTEXT_TIMEOUT_MS = 5_000;
const WORKER_RELAY_TIMEOUT_MS = 5_000;

let activeTabId: number | undefined;
let mediaStream: MediaStream | undefined;
let audioContext: AudioContext | undefined;
let meterInterval: number | undefined;
let silentSince: number | undefined;
let chromaHistory: Array<{ time: number; chroma: number[] }> = [];
const chordHysteresis = new ChordHysteresis();
let captureOperation = Promise.resolve();
let meterUpdateInProgress = false;
let meterUpdateTask: Promise<void> | undefined;
let hasLoggedFirstAnalysis = false;
let analysisGeneration = 0;

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (
    message.type === "PING_OFFSCREEN" ||
    message.type === "QUERY_CAPTURE" ||
    message.type === "START_CAPTURE" ||
    message.type === "STOP_CAPTURE" ||
    message.type === "RESET_ANALYSIS"
  ) {
    console.info("[Chordify offscreen] Received message", { type: message.type });
  }

  if (message.type === "PING_OFFSCREEN") {
    sendResponse({ ok: true, ready: true });
    return;
  }

  if (message.type === "QUERY_CAPTURE") {
    const response = { ok: true, running: Boolean(mediaStream), tabId: activeTabId };
    console.info("[Chordify offscreen] Capture state", response);
    sendResponse(response);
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
        console.error("[Chordify offscreen] Could not start audio capture:", error);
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
        console.error("[Chordify offscreen] Could not stop audio capture:", error);
        sendResponse({ ok: false, error: errorMessage(error) });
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
  console.info("[Chordify offscreen] Starting capture", { tabId });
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

    console.info("[Chordify offscreen] Calling getUserMedia", { tabId });
    mediaStream = await getUserMediaWithTimeout(constraints);
    console.info("[Chordify offscreen] getUserMedia succeeded", {
      tabId,
      tracks: mediaStream.getTracks().map((track) => ({
        kind: track.kind,
        readyState: track.readyState,
      })),
    });

    console.info("[Chordify offscreen] Creating AudioContext", { tabId });
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(mediaStream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = FFT_SIZE;

    source.connect(analyser);
    analyser.connect(audioContext.destination);
    console.info("[Chordify offscreen] Audio graph connected; resuming context", {
      tabId,
      state: audioContext.state,
      sampleRate: audioContext.sampleRate,
    });
    await resumeAudioContext(audioContext);
    const sampleRate = audioContext.sampleRate;
    console.info("[Chordify offscreen] AudioContext is running", {
      tabId,
      state: audioContext.state,
      sampleRate,
    });

    for (const track of mediaStream.getTracks()) {
      track.addEventListener("ended", () => {
        void enqueueCaptureOperation(() => stopCapture(tabId));
      });
    }

    silentSince = undefined;
    chromaHistory = [];
    chordHysteresis.reset();
    analysisGeneration += 1;
    meterUpdateInProgress = false;
    hasLoggedFirstAnalysis = false;
    await notifyTab(tabId, { type: "CAPTURE_STATUS", status: "running" });
    console.info("[Chordify offscreen] Capture running; starting analysis timer", { tabId });
    meterInterval = window.setInterval(() => {
      if (meterUpdateInProgress) {
        return;
      }

      meterUpdateInProgress = true;
      meterUpdateTask = updateMeter(analyser, sampleRate, tabId)
        .catch((error: unknown) => {
          console.error("[Chordify offscreen] Audio analysis or message relay failed:", error);
          void failCapture(tabId, error).catch((failureError: unknown) => {
            console.error("[Chordify offscreen] Could not report analysis failure:", failureError);
          });
        })
        .finally(() => {
          meterUpdateInProgress = false;
          meterUpdateTask = undefined;
        });
    }, METER_INTERVAL_MS);
  } catch (error) {
    await releaseAudioResources();
    activeTabId = undefined;
    console.error("[Chordify offscreen] Capture setup failed; released resources.", error);
    throw error;
  }
}

async function stopCapture(tabId?: number): Promise<void> {
  if (typeof tabId === "number" && activeTabId !== tabId) {
    return;
  }

  const stoppedTabId = activeTabId;
  activeTabId = undefined;
  analysisGeneration += 1;
  silentSince = undefined;
  chromaHistory = [];
  chordHysteresis.reset();
  await releaseAudioResources();
  await meterUpdateTask;

  if (typeof stoppedTabId === "number") {
    console.info("[Chordify offscreen] Capture resources released", { tabId: stoppedTabId });
    try {
      await notifyTab(stoppedTabId, { type: "CAPTURE_STATUS", status: "stopped" });
    } catch (error) {
      console.error("[Chordify offscreen] Could not relay stopped status:", error);
    }
  }
}

async function resetAnalysis(tabId: number): Promise<void> {
  analysisGeneration += 1;
  chromaHistory = [];
  chordHysteresis.reset();
  silentSince = undefined;
  const inFlightUpdate = meterUpdateTask;
  if (inFlightUpdate) {
    await inFlightUpdate.catch(() => undefined);
  }
  if (activeTabId !== tabId) {
    return;
  }
  console.info("[Chordify offscreen] Reset key and chord analysis", { tabId });
  await notifyTab(tabId, { type: "SONG_RESET" });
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
  const generation = analysisGeneration;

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
  if (!hasLoggedFirstAnalysis) {
    hasLoggedFirstAnalysis = true;
    console.info("[Chordify offscreen] First analysis frame", {
      tabId,
      rms,
      silent,
      hasChroma: chroma !== null,
      key: confidentKey ? `${confidentKey.tonic} ${confidentKey.mode}` : "detecting",
      chord: chord?.label ?? "-",
    });
  }
  if (activeTabId !== tabId || generation !== analysisGeneration) {
    return;
  }
  await notifyTab(tabId, {
    type: "METER_UPDATE",
    level: Math.min(1, rms * 3),
    silent,
    chroma,
    key: confidentKey,
    chord,
  });
}

async function notifyTab(tabId: number, message: TabUpdateMessage): Promise<void> {
  if (message.type !== "METER_UPDATE") {
    console.info("[Chordify offscreen] Relaying tab update through service worker", {
      tabId,
      type: message.type,
    });
  }
  try {
    const response = await withTimeout(
      chrome.runtime.sendMessage({
        type: "OFFSCREEN_TAB_MESSAGE",
        tabId,
        message,
      }) as Promise<CaptureResponse>,
      WORKER_RELAY_TIMEOUT_MS,
      `Service worker relay for ${message.type}`,
    );
    if (!response?.ok) {
      throw new Error(response?.error ?? `Service worker rejected ${message.type} relay.`);
    }
  } catch (relayError) {
    console.error("[Chordify offscreen] Worker relay failed; trying direct tab delivery.", {
      tabId,
      type: message.type,
      error: relayError,
    });
    try {
      await withTimeout(
        chrome.tabs.sendMessage(tabId, message),
        WORKER_RELAY_TIMEOUT_MS,
        `Direct tab message ${message.type}`,
      );
      console.warn("[Chordify offscreen] Direct tab delivery succeeded as relay fallback.", {
        tabId,
        type: message.type,
      });
    } catch (directError) {
      throw new Error(
        `Worker relay failed (${errorMessage(relayError)}); direct tab delivery also failed (${errorMessage(directError)}).`,
      );
    }
  }
}

async function getUserMediaWithTimeout(constraints: MediaStreamConstraints): Promise<MediaStream> {
  let timedOut = false;
  const acquisition = navigator.mediaDevices.getUserMedia(constraints).then((stream) => {
    if (timedOut) {
      console.error("[Chordify offscreen] getUserMedia resolved after timeout; stopping late stream.");
      for (const track of stream.getTracks()) {
        track.stop();
      }
      throw new Error("getUserMedia resolved after its timeout; the late stream was released.");
    }
    return stream;
  });

  try {
    return await withTimeout(
      acquisition,
      GET_USER_MEDIA_TIMEOUT_MS,
      "navigator.mediaDevices.getUserMedia",
    );
  } catch (error) {
    timedOut = true;
    throw error;
  }
}

async function resumeAudioContext(context: AudioContext): Promise<void> {
  await withTimeout(context.resume(), AUDIO_CONTEXT_TIMEOUT_MS, "AudioContext.resume()");
  if (context.state === "running") {
    return;
  }

  await withTimeout(
    new Promise<void>((resolve, reject) => {
      const onStateChange = (): void => {
        if (context.state === "running") {
          context.removeEventListener("statechange", onStateChange);
          resolve();
        } else if (context.state === "closed") {
          context.removeEventListener("statechange", onStateChange);
          reject(new Error("AudioContext closed before it could start running."));
        }
      };

      context.addEventListener("statechange", onStateChange);
      onStateChange();
    }),
    AUDIO_CONTEXT_TIMEOUT_MS,
    `AudioContext remained ${context.state} after resume()`,
  );
}

async function failCapture(tabId: number, error: unknown): Promise<void> {
  const detail = `Audio analysis failed: ${errorMessage(error)}`;
  await enqueueCaptureOperation(async () => {
    if (activeTabId !== tabId) {
      return;
    }
    await stopCapture(tabId);
    try {
      await notifyTab(tabId, { type: "CAPTURE_STATUS", status: "error", detail });
    } catch (notifyError) {
      console.error("[Chordify offscreen] Could not relay analysis error to tab:", notifyError);
    }
  }).catch((stopError: unknown) => {
    console.error("[Chordify offscreen] Could not stop after analysis failure:", stopError);
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${operation} timed out after ${timeoutMs} ms.`));
    }, timeoutMs);

    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return error.name !== "Error" ? `${error.name}: ${error.message}` : error.message;
}
