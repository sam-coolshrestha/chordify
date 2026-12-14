import type { CaptureResponse, ExtensionMessage, TabUpdateMessage } from "./messages";

const OFFSCREEN_URL = "offscreen.html";
const SUPPORTED_URLS = ["https://www.youtube.com/", "https://open.spotify.com/"];
const OFFSCREEN_READY_TIMEOUT_MS = 10_000;
const STREAM_ID_TIMEOUT_MS = 10_000;
const START_RESPONSE_TIMEOUT_MS = 35_000;
const TAB_MESSAGE_TIMEOUT_MS = 4_000;

let captureToggle = Promise.resolve();
let hasRelayedMeterUpdate = false;

chrome.action.onClicked.addListener((tab) => {
  console.info("[Chordify worker] Toolbar action clicked", { tabId: tab.id, url: tab.url });
  const operation = captureToggle.then(() => toggleCapture(tab));
  captureToggle = operation.catch((error: unknown) => {
    console.error("[Chordify worker] Unhandled toolbar action failure:", error);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  console.info("[Chordify worker] Tab closed", { tabId });
  void stopCaptureForClosedTab(tabId);
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  if (message.type === "SONG_CHANGED" && typeof sender.tab?.id === "number") {
    console.info("[Chordify worker] Song change received", {
      tabId: sender.tab.id,
      songId: message.songId,
    });
    void resetAnalysisForTab(sender.tab.id)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => {
        console.error("[Chordify worker] Could not reset key analysis:", error);
        sendResponse({ ok: false, error: errorMessage(error) });
      });
    return true;
  }

  if (message.type === "OFFSCREEN_TAB_MESSAGE") {
    if (sender.url !== chrome.runtime.getURL(OFFSCREEN_URL)) {
      const error = "Rejected tab relay from an unexpected extension context.";
      console.error("[Chordify worker]", error, { senderUrl: sender.url });
      sendResponse({ ok: false, error });
      return;
    }

    void relayOffscreenMessage(message.tabId, message.message)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => {
        console.error("[Chordify worker] Could not relay offscreen message:", error);
        sendResponse({ ok: false, error: errorMessage(error) });
      });
    return true;
  }
});

async function toggleCapture(tab: chrome.tabs.Tab): Promise<void> {
  if (typeof tab.id !== "number") {
    console.error("[Chordify worker] Active tab has no id; cannot capture.");
    return;
  }

  if (!tab.url || !SUPPORTED_URLS.some((url) => tab.url?.startsWith(url))) {
    console.warn("[Chordify worker] Capture requested on an unsupported tab.", { url: tab.url });
    return;
  }

  try {
    try {
      await notifyTab(tab.id, { type: "SHOW_OVERLAY" });
    } catch (error) {
      console.warn("[Chordify worker] Could not reveal overlay; continuing capture:", error);
    }
    await notifyTab(tab.id, { type: "CAPTURE_STATUS", status: "starting" });

    await ensureOffscreenDocument();
    console.info("[Chordify worker] Querying offscreen capture state", { tabId: tab.id });
    const state = await sendToOffscreen({ type: "QUERY_CAPTURE" });
    console.info("[Chordify worker] Offscreen capture state", state);

    if (state.running && state.tabId === tab.id) {
      console.info("[Chordify worker] Stopping existing capture for toolbar toggle.", {
        tabId: tab.id,
      });
      const stopped = await sendToOffscreen({ type: "STOP_CAPTURE", tabId: tab.id });
      if (!stopped.ok) {
        throw new Error(stopped.error ?? "Could not stop the existing capture.");
      }
      return;
    }

    if (state.running && typeof state.tabId === "number") {
      console.warn("[Chordify worker] Releasing stale capture from another tab.", {
        previousTabId: state.tabId,
        requestedTabId: tab.id,
      });
      const stopped = await sendToOffscreen({ type: "STOP_CAPTURE", tabId: state.tabId });
      if (!stopped.ok) {
        throw new Error(stopped.error ?? "Could not stop the previous tab capture.");
      }
    }

    console.info("[Chordify worker] Requesting tab media stream id", { tabId: tab.id });
    const streamId = await withTimeout(
      new Promise<string>((resolve, reject) => {
        chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (id) => {
          const error = chrome.runtime.lastError;
          if (error) {
            reject(new Error(error.message));
          } else {
            resolve(id);
          }
        });
      }),
      STREAM_ID_TIMEOUT_MS,
      "chrome.tabCapture.getMediaStreamId",
    );
    console.info("[Chordify worker] Tab media stream id acquired", { tabId: tab.id });

    console.info("[Chordify worker] Sending START_CAPTURE to offscreen document", {
      tabId: tab.id,
    });
    const result = await sendToOffscreen(
      { type: "START_CAPTURE", tabId: tab.id, streamId },
      START_RESPONSE_TIMEOUT_MS,
    );
    console.info("[Chordify worker] START_CAPTURE response", { tabId: tab.id, result });
    if (!result.ok) {
      throw new Error(result.error ?? "Offscreen document could not start audio capture.");
    }
  } catch (error) {
    const detail = errorMessage(error);
    console.error("[Chordify worker] Audio capture start failed:", error);
    await stopCaptureAfterFailure(tab.id);
    await notifyCaptureError(tab.id, detail);
  }
}

async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) {
    console.info("[Chordify worker] Offscreen document already exists.");
  } else {
    console.info("[Chordify worker] Creating offscreen document.");
    await withTimeout(
      chrome.offscreen.createDocument({
        url: OFFSCREEN_URL,
        reasons: [chrome.offscreen.Reason.USER_MEDIA],
        justification: "Capture tab audio and keep playback audible while analyzing music.",
      }),
      OFFSCREEN_READY_TIMEOUT_MS,
      "Offscreen document creation",
    );
  }

  const deadline = Date.now() + OFFSCREEN_READY_TIMEOUT_MS;
  let lastError: unknown = new Error("Offscreen listener has not responded yet.");
  while (Date.now() < deadline) {
    try {
      const response = await sendToOffscreen({ type: "PING_OFFSCREEN" }, 1_000);
      if (response.ok && response.ready) {
        console.info("[Chordify worker] Offscreen message listener is ready.");
        return;
      }
      lastError = new Error(response.error ?? "Offscreen listener did not confirm readiness.");
    } catch (error) {
      lastError = error;
    }
    await delay(150);
  }

  throw new Error(`Offscreen document did not become ready: ${errorMessage(lastError)}`);
}

async function hasOffscreenDocument(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  });
  return contexts.length > 0;
}

async function resetAnalysisForTab(tabId: number): Promise<void> {
  if (!(await hasOffscreenDocument())) {
    console.info("[Chordify worker] Ignoring song change; capture document is not open.");
    return;
  }

  const state = await sendToOffscreen({ type: "QUERY_CAPTURE" });
  if (state.running && state.tabId === tabId) {
    const response = await sendToOffscreen({ type: "RESET_ANALYSIS", tabId });
    if (!response.ok) {
      throw new Error(response.error ?? "Offscreen analysis reset failed.");
    }
  }
}

async function stopCaptureForClosedTab(tabId: number): Promise<void> {
  try {
    if (!(await hasOffscreenDocument())) {
      return;
    }

    console.info("[Chordify worker] Releasing capture for closed tab", { tabId });
    const response = await sendToOffscreen({ type: "STOP_CAPTURE", tabId });
    if (!response.ok) {
      throw new Error(response.error ?? "Offscreen capture stop failed.");
    }
  } catch (error) {
    console.error("[Chordify worker] Could not stop capture after tab close:", error);
  }
}

async function stopCaptureAfterFailure(tabId: number): Promise<void> {
  try {
    if (!(await hasOffscreenDocument())) {
      return;
    }
    const response = await sendToOffscreen({ type: "STOP_CAPTURE", tabId });
    if (!response.ok) {
      console.error("[Chordify worker] Cleanup after failed start was rejected:", response.error);
    }
  } catch (error) {
    console.error("[Chordify worker] Cleanup after failed start failed:", error);
  }
}

async function notifyCaptureError(tabId: number, detail: string): Promise<void> {
  try {
    await notifyTab(tabId, { type: "CAPTURE_STATUS", status: "error", detail });
  } catch (error) {
    console.error("[Chordify worker] Could not display capture error in tab:", error);
  }
}

async function relayOffscreenMessage(tabId: number, message: TabUpdateMessage): Promise<void> {
  if (message.type !== "METER_UPDATE") {
    console.info("[Chordify worker] Relaying offscreen update", {
      tabId,
      type: message.type,
    });
  } else if (!hasRelayedMeterUpdate) {
    hasRelayedMeterUpdate = true;
    console.info("[Chordify worker] Relaying first audio analysis update", { tabId });
  }

  await notifyTab(tabId, message);
}

async function notifyTab(tabId: number, message: ExtensionMessage): Promise<void> {
  console.info("[Chordify worker] Sending message to tab", { tabId, type: message.type });
  await withTimeout(
    chrome.tabs.sendMessage(tabId, message),
    TAB_MESSAGE_TIMEOUT_MS,
    `Message ${message.type} to tab ${tabId}`,
  );
}

async function sendToOffscreen(
  message: ExtensionMessage,
  timeoutMs = 5_000,
): Promise<CaptureResponse> {
  console.info("[Chordify worker] Sending message to offscreen", { type: message.type });
  const response = await withTimeout(
    chrome.runtime.sendMessage(message) as Promise<CaptureResponse>,
    timeoutMs,
    `Offscreen message ${message.type}`,
  );
  console.info("[Chordify worker] Offscreen replied", { type: message.type, response });
  return response;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${operation} timed out after ${timeoutMs} ms.`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function delay(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, timeoutMs));
}

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return error.name !== "Error" ? `${error.name}: ${error.message}` : error.message;
}
