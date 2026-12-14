import type { KeyEstimate } from "./dsp/key-detection";
import type { ChordEstimate } from "./dsp/chord-detection";

export type TabUpdateMessage =
  | { type: "SONG_RESET" }
  | { type: "KEY_UPDATE"; key: KeyEstimate | null }
  | { type: "CHORD_UPDATE"; chord: ChordEstimate | null }
  | { type: "CAPTURE_STATUS"; status: "starting" | "running" | "stopped" | "error"; detail?: string }
  | { type: "METER_UPDATE"; level: number; silent: boolean; chroma: number[] | null; key: KeyEstimate | null; chord: ChordEstimate | null };

export type ExtensionMessage =
  | { type: "START_CAPTURE"; tabId: number; streamId: string }
  | { type: "STOP_CAPTURE"; tabId?: number }
  | { type: "QUERY_CAPTURE" }
  | { type: "PING_OFFSCREEN" }
  | { type: "SONG_CHANGED"; songId: string }
  | { type: "RESET_ANALYSIS"; tabId: number }
  | { type: "SHOW_OVERLAY" }
  | { type: "OFFSCREEN_TAB_MESSAGE"; tabId: number; message: TabUpdateMessage }
  | TabUpdateMessage;

export type CaptureResponse = {
  ok: boolean;
  ready?: boolean;
  running?: boolean;
  tabId?: number;
  error?: string;
};
