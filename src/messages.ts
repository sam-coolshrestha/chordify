export type ExtensionMessage =
  | { type: "START_CAPTURE"; tabId: number; streamId: string }
  | { type: "STOP_CAPTURE"; tabId?: number }
  | { type: "QUERY_CAPTURE" }
  | { type: "CAPTURE_STATUS"; status: "starting" | "running" | "stopped" | "error"; detail?: string }
  | { type: "METER_UPDATE"; level: number; silent: boolean; chroma: number[] | null };

export type CaptureResponse = {
  ok: boolean;
  running?: boolean;
  tabId?: number;
  error?: string;
};
