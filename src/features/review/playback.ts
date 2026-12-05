import "server-only";

import { getDriveAccess } from "./drive-token";
import { playbackFor, toVideoSource } from "./video-source";

export type ResolvedPlayback = {
  /** Null when the video cannot be played here (not configured, or a provider we cannot play). */
  url: string | null;
  /** When the access in the URL ends, or null when it does not expire (direct links). */
  expiresAtMs: number | null;
};

/**
 * The player URL for a review's stored video. Call only for a review link the database has just
 * accepted: for Drive it mints (or reuses) a short-lived read-only token, which anyone holding the
 * link can then see in the page.
 */
export async function resolvePlayback(video: {
  provider: string;
  ref: string;
}): Promise<ResolvedPlayback> {
  const source = toVideoSource(video.provider, video.ref);
  if (!source) return { url: null, expiresAtMs: null };
  if (source.provider === "direct") return { url: source.url, expiresAtMs: null };

  const access = await getDriveAccess();
  const playback = playbackFor(source, access?.token);
  return playback.ok
    ? { url: playback.url, expiresAtMs: access?.expiresAtMs ?? null }
    : { url: null, expiresAtMs: null };
}
