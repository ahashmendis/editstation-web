/**
 * Provider-independent review video sources (docs/EDITOR_WORKSPACE_ARCHITECTURE.md section 3.2).
 * Pure: no server or browser imports, so the parsing and URL building are unit tested and the
 * same code validates on the server (admin actions) and builds the URL for the player.
 *
 * Stored as review_sessions.video_provider + video_ref:
 *   - "gdrive": a Google Drive FILE id. Played through the official Drive API with a public,
 *     referrer- and API-restricted browser key (NEXT_PUBLIC_DRIVE_API_KEY). The file must be shared
 *     as "Anyone with the link"; the id and key are visible to the reviewer (residual risk,
 *     docs/SECURITY_AND_PRIVACY.md).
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

export type Playback = { ok: true; url: string } | { ok: false; reason: "not_configured" };

/**
 * The URL the <video> element plays. Only the public Drive browser key is ever put in it; it is
 * passed in explicitly (never read from other environment variables here).
 */
export function playbackFor(source: VideoSource, driveApiKey: string | undefined): Playback {
  if (source.provider === "direct") return { ok: true, url: source.url };
  const key = driveApiKey?.trim();
  if (!key) return { ok: false, reason: "not_configured" };
  return {
    ok: true,
    url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(source.fileId)}?alt=media&key=${encodeURIComponent(key)}`,
  };
}

/** The public Drive key from the environment (NEXT_PUBLIC_*, public by design), or undefined. */
export function driveApiKeyFromEnv(): string | undefined {
  return process.env.NEXT_PUBLIC_DRIVE_API_KEY?.trim() || undefined;
}
