import type { ActionType } from "./context";
import type { TapEfficiency } from "./types";

const NOUN: Record<ActionType, string> = {
  RESCHEDULE: "reschedule message",
  MED_CHECKIN: "caregiver check-in",
  SOS_ALERT: "urgent alert",
  ROOM_COMFORT: "comfort request",
  FREE_MESSAGE: "message",
};

export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
}

/** e.g. "6 taps → 52-word reschedule message + push notification + .ics update" */
export function buildEfficiency(taps: number, action: ActionType, message: string, outputs: string[]): TapEfficiency {
  const words = countWords(message);
  const tapLabel = `${taps} ${taps === 1 ? "tap" : "taps"}`;
  const summary = [`${tapLabel} → ${words}-word ${NOUN[action]}`, ...outputs].join(" + ");
  return { taps, words, outputs, summary };
}
