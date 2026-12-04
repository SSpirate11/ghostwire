export type Channel = "ntfy" | "webhook" | "ics" | "medlog";
export type ChannelStatus = "sent" | "failed" | "skipped" | "dry-run";

export interface ChannelResult {
  channel: Channel;
  status: ChannelStatus;
  detail: string;
}

export interface DispatchResponse {
  ok: boolean;
  results: ChannelResult[];
  error?: string;
}
