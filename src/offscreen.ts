import type { CaptureResponse, ExtensionMessage } from "./messages";

const SILENCE_THRESHOLD = 0.008;
const SILENCE_DELAY_MS = 2200;
const METER_INTERVAL_MS = 120;

let activeTabId: number | undefined;
let mediaStream: MediaStream | undefined;
let audioContext: AudioContext | undefined;
let meterInterval: number | undefined;
let silentSince: number | undefined;
let captureOperation = Promise.resolve();

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type === "QUERY_CAPTURE") {
    sendResponse({ ok: true, running: Boolean(mediaStream), tabId: activeTabId });
    return;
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
    analyser.fftSize = 2048;

    source.connect(analyser);
    analyser.connect(audioContext.destination);
    await audioContext.resume();

    for (const track of mediaStream.getTracks()) {
      track.addEventListener("ended", () => {
        void enqueueCaptureOperation(() => stopCapture(tabId));
      });
    }

    silentSince = undefined;
    meterInterval = window.setInterval(() => {
      void updateMeter(analyser, tabId);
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
  await releaseAudioResources();

  if (typeof stoppedTabId === "number") {
    await notifyTab(stoppedTabId, { type: "CAPTURE_STATUS", status: "stopped" });
  }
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

async function updateMeter(analyser: AnalyserNode, tabId: number): Promise<void> {
  if (activeTabId !== tabId) {
    return;
  }

  const samples = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(samples);
  let sumSquares = 0;
  for (const sample of samples) {
    const normalized = (sample - 128) / 128;
    sumSquares += normalized * normalized;
  }

  const rms = Math.sqrt(sumSquares / samples.length);
  const now = Date.now();
  if (rms < SILENCE_THRESHOLD) {
    silentSince ??= now;
  } else {
    silentSince = undefined;
  }

  const silent = typeof silentSince === "number" && now - silentSince >= SILENCE_DELAY_MS;
  await notifyTab(tabId, {
    type: "METER_UPDATE",
    level: Math.min(1, rms * 3),
    silent,
  });
}

async function notifyTab(tabId: number, message: ExtensionMessage): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    console.warn(`Could not notify tab ${tabId}:`, error);
  }
}
