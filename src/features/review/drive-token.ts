import "server-only";

import { createSign } from "node:crypto";

/**
 * Short-lived, read-only Google Drive access for the review player.
 *
 * A Google service account (a robot account owned by the studio) is given Viewer access to one
 * Drive folder of review copies. For a valid review link the server asks Google for an access
 * token that lasts about an hour and hands only that token to the page; the browser then streams
 * the video straight from Google, so no video passes through this site and reviewers need no
 * Google account. The long-term key (DRIVE_SERVICE_ACCOUNT_JSON) never leaves the server and must
 * never get a NEXT_PUBLIC_ name. A token can read what the service account can read, so only
 * review copies belong in the shared folder.
 */

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ASSERTION_LIFETIME_S = 3600;
/** A cached token is reused only while this much of its life remains (so a viewer gets a usable one). */
const MIN_REMAINING_MS = 15 * 60_000;

export type ServiceAccount = { clientEmail: string; privateKey: string };
export type DriveAccess = { token: string; expiresAtMs: number };

/** The e-mail and private key from the JSON key file Google gives out; null if unusable. */
export function parseServiceAccount(json: string | undefined): ServiceAccount | null {
  if (!json?.trim()) return null;
  try {
    const data: unknown = JSON.parse(json);
    if (typeof data !== "object" || data === null) return null;
    const { client_email: email, private_key: key } = data as Record<string, unknown>;
    if (typeof email !== "string" || typeof key !== "string" || !email || !key) return null;
    return { clientEmail: email, privateKey: key };
  } catch {
    return null;
  }
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** A signed (RS256) request asking Google for a read-only Drive token, valid for one hour. */
export function buildAssertion(account: ServiceAccount, nowSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: DRIVE_SCOPE,
      aud: TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + ASSERTION_LIFETIME_S,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${base64url(signer.sign(account.privateKey))}`;
}

// One token per server instance, reused until it is close to expiry. Not an access decision: the
// page still checks the review link in the database on every request before using it.
let cached: DriveAccess | null = null;
// Requests that arrive while a token is being fetched wait for that one call to Google.
let inflight: Promise<DriveAccess | null> | null = null;

/** Test helper: forget the cached token. */
export function resetDriveAccessCache() {
  cached = null;
  inflight = null;
}

/**
 * A Drive token for the review player, or null when the service account is not configured or
 * Google refuses (the player then shows its "not set up" state). Failures are not cached. Only a
 * fixed message and Google's status or error code are logged, never the key, the signed request or
 * a token.
 */
export async function getDriveAccess(now: number = Date.now()): Promise<DriveAccess | null> {
  if (cached && cached.expiresAtMs - now >= MIN_REMAINING_MS) return cached;

  const account = parseServiceAccount(process.env.DRIVE_SERVICE_ACCOUNT_JSON);
  if (!account) {
    if (process.env.DRIVE_SERVICE_ACCOUNT_JSON?.trim()) {
      console.error("drive token: DRIVE_SERVICE_ACCOUNT_JSON is set but is not a usable key file");
    }
    return null;
  }

  inflight ??= mint(account, now).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function mint(account: ServiceAccount, now: number): Promise<DriveAccess | null> {
  try {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: buildAssertion(account, Math.floor(now / 1000)),
      }).toString(),
      cache: "no-store",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      const code = typeof body?.error === "string" ? body.error : "unknown";
      console.error(`drive token: Google refused the request (HTTP ${response.status}, ${code})`);
      return null;
    }
    const data = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof data.access_token !== "string" || !data.access_token) {
      console.error("drive token: Google's answer had no access token");
      return null;
    }
    const lifetimeS = typeof data.expires_in === "number" ? data.expires_in : ASSERTION_LIFETIME_S;
    cached = { token: data.access_token, expiresAtMs: now + lifetimeS * 1000 };
    return cached;
  } catch {
    console.error("drive token: the request to Google failed");
    return null;
  }
}
