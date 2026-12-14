import type { CaptureResponse, ExtensionMessage } from "./messages";

const OFFSCREEN_URL = "offscreen.html";
const SUPPORTED_URLS = ["https://www.youtube.com/", "https://open.spotify.com/"];

chrome.action.onClicked.addListener((tab) => {
  void toggleCapture(tab);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void stopCaptureForClosedTab(tabId);
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  if (message.type !== "SONG_CHANGED" || typeof sender.tab?.id !== "number") {
    return;
  }

  void resetAnalysisForTab(sender.tab.id)
    .then(() => sendResponse({ ok: true }))
    .catch((error: unknown) => {
      console.error("Could not reset key analysis after song change:", error);
      sendResponse({ ok: false, error: String(error) });
    });
  return true;
});

async function toggleCapture(tab: chrome.tabs.Tab): Promise<void> {
  if (typeof tab.id !== "number") {
    return;
  }

  if (!tab.url || !SUPPORTED_URLS.some((url) => tab.url?.startsWith(url))) {
    return;
  }

  try {
    await notifyTab(tab.id, { type: "SHOW_OVERLAY" });
    await ensureOffscreenDocument();
    const state = await sendToOffscreen({ type: "QUERY_CAPTURE" });

    if (state.running && state.tabId === tab.id) {
      await sendToOffscreen({ type: "STOP_CAPTURE", tabId: tab.id });
      return;
    }

    if (state.running && typeof state.tabId === "number") {
      await sendToOffscreen({ type: "STOP_CAPTURE", tabId: state.tabId });
    }

    await notifyTab(tab.id, { type: "CAPTURE_STATUS", status: "starting" });
    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (id) => {
        const error = chrome.runtime.lastError;
        if (error) {
          reject(new Error(error.message));
        } else {
          resolve(id);
        }
      });
    });
    const result = await sendToOffscreen({
      type: "START_CAPTURE",
      tabId: tab.id,
      streamId,
    });

    if (!result.ok) {
      throw new Error(result.error ?? "Could not start tab audio capture.");
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("Audio capture failed:", detail);
    await notifyTab(tab.id, { type: "CAPTURE_STATUS", status: "error", detail });
  }
}

async function stopCaptureForClosedTab(tabId: number): Promise<void> {
  try {
    if (!(await hasOffscreenDocument())) {
      return;
    }

    await sendToOffscreen({ type: "STOP_CAPTURE", tabId });
  } catch (error) {
    console.error("Could not stop capture after tab close:", error);
  }
}

async function resetAnalysisForTab(tabId: number): Promise<void> {
  if (!(await hasOffscreenDocument())) {
    return;
  }

  const state = await sendToOffscreen({ type: "QUERY_CAPTURE" });
  if (state.running && state.tabId === tabId) {
    await sendToOffscreen({ type: "RESET_ANALYSIS", tabId });
  }
}

async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: "Capture tab audio and keep playback audible while measuring volume.",
  });
}

async function hasOffscreenDocument(): Promise<boolean> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  });
  return contexts.length > 0;
}

async function sendToOffscreen(message: ExtensionMessage): Promise<CaptureResponse> {
  return chrome.runtime.sendMessage(message) as Promise<CaptureResponse>;
}

async function notifyTab(tabId: number, message: ExtensionMessage): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    console.warn(`Could not notify tab ${tabId}:`, error);
  }
}
