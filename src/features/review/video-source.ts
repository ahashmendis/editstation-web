/**
 * Provider-independent review video sources (docs/EDITOR_WORKSPACE_ARCHITECTURE.md section 3.2).
 * Pure: no server or browser imports, so the parsing and URL building are unit tested and the
 * same code validates on the server (admin actions) and builds the URL for the player.
 *
 * Stored as review_sessions.video_provider + video_ref:
 *   - "gdrive": a Google Drive FILE id. Played straight from the Drive API with a short-lived,
 *     read-only token the server mints for a valid review link (drive-token.ts). The file must sit
 *     in the Drive folder shared with the studio's service account; the file id and the token are
 *     visible to the reviewer (residual risk, docs/SECURITY_AND_PRIVACY.md).
 *   - "direct": a plain https video file URL (tests, or a file host that serves video directly).
 * Adding a provider = a new union member, a parser and a playback adapter; no schema change
 * beyond allowing the provider name.
 */

export const VIDEO_PROVIDERS = ["gdrive", "direct"] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];

export type VideoSource =
  { provider: "gdrive"; fileId: string } | { provider: "direct"; url: string };

export const PROVIDER_LABEL: Record<VideoProvider, string> = {
  gdrive: "Google Drive file",
  direct: "Direct video link (https)",
};

// Same shape the database accepts (review_sessions_video_ref_chk).
const DRIVE_ID = /^[A-Za-z0-9_-]{10,200}$/;
// A pasted bare id must look like a real Drive id (they are 25 to 44 characters today).
const BARE_DRIVE_ID = /^[A-Za-z0-9_-]{20,200}$/;
const DRIVE_HOSTS = new Set([
  "drive.google.com",
  "docs.google.com",
  "drive.usercontent.google.com",
]);

/**
 * The file id from a Google Drive file link or a bare id, or null. Accepts
 * /file/d/<id>/(view|preview|edit), open?id=<id>, uc?id=<id> (also under /u/<n>/),
 * drive.usercontent.google.com/download?id=<id>. Refuses folders, Docs/Sheets/Slides, other
 * hosts, non-https links and anything else.
 */
export function parseDriveFileId(input: string): string | null {
  const text = input.trim();
  if (text === "") return null;
  if (!text.includes("/") && !text.includes(".")) {
    return BARE_DRIVE_ID.test(text) ? text : null;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!DRIVE_HOSTS.has(url.hostname.toLowerCase())) return null;

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.some((s) => s === "folders" || s === "drive")) return null;

  // /file/d/<id>[/...] (docs.google.com/file/d/... is the older form of the same link)
  const fileIndex = segments.indexOf("file");
  if (fileIndex !== -1) {
    if (segments[fileIndex + 1] !== "d") return null;
    const id = segments[fileIndex + 2] ?? "";
    return DRIVE_ID.test(id) ? id : null;
  }
  if (url.hostname === "docs.google.com") return null; // documents, spreadsheets, forms...

  // open?id=, uc?id= (optionally /u/<n>/uc), usercontent /download?id=
  const last = segments.at(-1);
  if (last === "open" || last === "uc" || last === "download") {
    const id = url.searchParams.get("id") ?? "";
    return DRIVE_ID.test(id) ? id : null;
  }
  return null;
}

/** A direct https video URL (no credentials in it), or null. */
export function parseDirectVideoUrl(input: string): string | null {
  const text = input.trim();
  if (text === "" || text.length > 2048 || /\s/.test(text)) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Validates what the admin pasted for a provider and returns the value to store. */
export function parseVideoInput(
  provider: VideoProvider,
  input: string,
): { ok: true; ref: string } | { ok: false; message: string } {
  if (provider === "gdrive") {
    const id = parseDriveFileId(input);
    return id
      ? { ok: true, ref: id }
      : {
          ok: false,
          message:
            "Paste a Google Drive file link (drive.google.com/file/d/…). Folder links do not work.",
        };
  }
  const url = parseDirectVideoUrl(input);
  return url
    ? { ok: true, ref: url }
    : { ok: false, message: "Paste a video file link that starts with https://." };
}

/** The stored provider + ref as a VideoSource, or null when it is not one we can play. */
export function toVideoSource(provider: string, ref: string): VideoSource | null {
  if (provider === "gdrive" && DRIVE_ID.test(ref)) return { provider, fileId: ref };
  if (provider === "direct" && parseDirectVideoUrl(ref) === ref) return { provider, url: ref };
  return null;
}

export type Playback =
  | {
      ok: true;
      url: string;
      /** Drive only: a short-lived read-only token the player sends as an Authorization header. */
      bearer: string | null;
    }
  | { ok: false; reason: "not_configured" };

/**
 * Where the player gets the video. For Drive the address is plain and the short-lived, read-only
 * token (see drive-token.ts) comes separately: Google no longer accepts a token inside the
 * address for downloads, so the player sends it as a header. No long-term key ever reaches here.
 */
export function playbackFor(source: VideoSource, driveAccessToken: string | undefined): Playback {
  if (source.provider === "direct") return { ok: true, url: source.url, bearer: null };
  const token = driveAccessToken?.trim();
  if (!token) return { ok: false, reason: "not_configured" };
  return {
    ok: true,
    url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(source.fileId)}?alt=media`,
    bearer: token,
  };
}
