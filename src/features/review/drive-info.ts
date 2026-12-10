import "server-only";

import { getDriveAccess } from "./drive-token";

/**
 * What the studio's Drive service account can see of a review copy when a review starts: whether it
 * can open the file, whether it is a video, and how long it is. "unavailable" means we could not
 * ask (Drive not set up, or Google did not answer): the review still starts, the length is simply
 * left empty.
 */
export type DriveFileInfo =
  | { status: "video"; durationMs: number | null }
  | { status: "unreadable" }
  | { status: "not_video" }
  | { status: "unavailable" };

const MAX_DURATION_MS = 86_400_000; // the database's own limit (24 hours)

/** Reads Drive's files.get answer (`fields=mimeType,videoMediaMetadata`); never throws. */
export function parseDriveFileInfo(data: unknown): DriveFileInfo {
  if (typeof data !== "object" || data === null) return { status: "unavailable" };
  const { mimeType, videoMediaMetadata } = data as {
    mimeType?: unknown;
    videoMediaMetadata?: { durationMillis?: unknown } | null;
  };
  if (typeof mimeType !== "string") return { status: "unavailable" };
  if (!mimeType.startsWith("video/")) return { status: "not_video" };
  // Drive sends the length as a string of milliseconds. Anything odd means "length not known".
  const raw = videoMediaMetadata?.durationMillis;
  const ms = typeof raw === "string" || typeof raw === "number" ? Number(raw) : Number.NaN;
  const durationMs = Number.isInteger(ms) && ms >= 1 && ms <= MAX_DURATION_MS ? ms : null;
  return { status: "video", durationMs };
}

/** Asks Drive about one file id with a short-lived read-only token (the id was parsed already). */
export async function getDriveFileInfo(fileId: string): Promise<DriveFileInfo> {
  const access = await getDriveAccess();
  if (!access) return { status: "unavailable" };
  try {
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=mimeType,videoMediaMetadata&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${access.token}` }, cache: "no-store" },
    );
    // 403/404: Google hides files the account cannot read, so both mean "cannot open it".
    if (response.status === 403 || response.status === 404) return { status: "unreadable" };
    if (!response.ok) return { status: "unavailable" };
    return parseDriveFileInfo(await response.json());
  } catch {
    return { status: "unavailable" };
  }
}
