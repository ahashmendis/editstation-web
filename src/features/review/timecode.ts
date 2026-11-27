/**
 * Pure timecode helpers for the review player (no browser or server imports, unit tested).
 * Positions are whole milliseconds (review_comments.position_ms). Frame display is non-drop-frame
 * at the nominal rate (rounded num/den), which is what editors read in their timeline.
 */

export const MAX_POSITION_MS = 86_400_000; // 24 hours: the database bound.

export type FrameRate = { num: number; den: number };

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/** Clamps to a whole, non-negative number of milliseconds within the database bound. */
export function clampMs(ms: number): number {
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return Math.min(Math.floor(ms), MAX_POSITION_MS);
}

/** Milliseconds as HH:MM:SS.mmm (e.g. 65_200 -> "00:01:05.200"). */
export function formatTimecode(ms: number): string {
  const total = clampMs(ms);
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}.${pad(millis, 3)}`;
}

/** Short clock for controls: M:SS, or H:MM:SS from one hour (e.g. 65_200 -> "1:05"). */
export function formatClock(ms: number): string {
  const total = Math.floor(clampMs(ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** Nominal whole frames per second for a rate (23.976 -> 24, 29.97 -> 30). Null if invalid. */
export function nominalFps(rate: FrameRate | null | undefined): number | null {
  if (!rate || !(rate.num > 0) || !(rate.den > 0)) return null;
  const fps = Math.round(rate.num / rate.den);
  return fps >= 1 ? fps : null;
}

/** The frame a position falls in (0-based), counted at the real rate. */
export function frameAt(ms: number, rate: FrameRate): number {
  return Math.floor((clampMs(ms) * rate.num) / (rate.den * 1000) + 1e-9);
}

/**
 * HH:MM:SS:FF (non-drop-frame) when the frame rate is known, otherwise null. The frame count is
 * taken at the real rate and split by the nominal rate, as editing software displays it.
 */
export function formatFrames(ms: number, rate: FrameRate | null | undefined): string | null {
  const fps = nominalFps(rate);
  if (!fps || !rate) return null;
  const frame = frameAt(ms, rate);
  const totalSeconds = Math.floor(frame / fps);
  const ff = frame % fps;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(ff)}`;
}

/**
 * Parses what a person types: "1:05", "01:05.2", "00:01:05.200", "65", "65.5". Returns whole
 * milliseconds, or null when the text is not a time within 24 hours. Minutes and seconds after the
 * first field must be below 60.
 */
export function parseTimecode(input: string): number | null {
  const text = input.trim();
  const match = /^(?:(\d{1,2}):)?(?:(\d{1,2}):)?(\d{1,5})(?:\.(\d{1,3}))?$/.exec(text);
  if (!match) return null;
  const [, a, b, s, frac] = match;
  let hours = 0;
  let minutes = 0;
  if (a !== undefined && b !== undefined) {
    hours = Number(a);
    minutes = Number(b);
  } else if (a !== undefined) {
    minutes = Number(a);
  }
  const seconds = Number(s);
  // With a minutes field, seconds must be a clock value; with an hours field, minutes too.
  if (a !== undefined && seconds >= 60) return null;
  if (a !== undefined && b !== undefined && minutes >= 60) return null;
  const millis = frac === undefined ? 0 : Number(frac.padEnd(3, "0"));
  const total = ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
  return total <= MAX_POSITION_MS ? total : null;
}
