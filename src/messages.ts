import type { KeyEstimate } from "./dsp/key-detection";

export type ExtensionMessage =
  | { type: "START_CAPTURE"; tabId: number; streamId: string }
  | { type: "STOP_CAPTURE"; tabId?: number }
  | { type: "QUERY_CAPTURE" }
  | { type: "SONG_CHANGED"; songId: string }
  | { type: "RESET_ANALYSIS"; tabId: number }
  | { type: "KEY_UPDATE"; key: KeyEstimate | null }
  | { type: "CAPTURE_STATUS"; status: "starting" | "running" | "stopped" | "error"; detail?: string }
  | { type: "METER_UPDATE"; level: number; silent: boolean; chroma: number[] | null; key: KeyEstimate | null };

export type CaptureResponse = {
  ok: boolean;
  running?: boolean;
  tabId?: number;
  error?: string;
};
