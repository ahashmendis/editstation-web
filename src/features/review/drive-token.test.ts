import { createPublicKey, createVerify, generateKeyPairSync } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  DRIVE_SCOPE,
  buildAssertion,
  getDriveAccess,
  parseServiceAccount,
  resetDriveAccessCache,
} from "./drive-token";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const account = {
  client_email: "reviews@example-project.iam.gserviceaccount.com",
  private_key: privateKey,
  token_uri: "https://oauth2.googleapis.com/token",
};

const b64 = (value: string) => JSON.parse(Buffer.from(value, "base64url").toString("utf8"));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetDriveAccessCache();
});

describe("parseServiceAccount", () => {
  it("reads the e-mail and key from the JSON a Google key file holds", () => {
    expect(parseServiceAccount(JSON.stringify(account))).toEqual({
      clientEmail: account.client_email,
      privateKey,
    });
  });

  it("is null when unset, blank, not JSON or missing a field (never throws)", () => {
    expect(parseServiceAccount(undefined)).toBeNull();
    expect(parseServiceAccount("  ")).toBeNull();
    expect(parseServiceAccount("not json")).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ client_email: "a@b.c" }))).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ private_key: privateKey }))).toBeNull();
  });
});

describe("buildAssertion", () => {
  it("signs a read-only Drive request for one hour with the service account key", () => {
    const parsed = parseServiceAccount(JSON.stringify(account))!;
    const jwt = buildAssertion(parsed, 1_700_000_000);
    const [header, claims, signature] = jwt.split(".");

    expect(b64(header)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(b64(claims)).toEqual({
      iss: account.client_email,
      scope: DRIVE_SCOPE,
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    expect(DRIVE_SCOPE).toBe("https://www.googleapis.com/auth/drive.readonly");

    const verify = createVerify("RSA-SHA256");
    verify.update(`${header}.${claims}`);
    expect(verify.verify(createPublicKey(publicKey), Buffer.from(signature, "base64url"))).toBe(
      true,
    );
  });
});

describe("getDriveAccess", () => {
  const tokenResponse = (token: string, expiresIn = 3600) =>
    new Response(JSON.stringify({ access_token: token, expires_in: expiresIn }), { status: 200 });

  beforeEach(() => {
    vi.stubEnv("DRIVE_SERVICE_ACCOUNT_JSON", JSON.stringify(account));
  });

  it("exchanges the signed request for a token and returns when it expires", async () => {
    const fetchMock = vi.fn().mockResolvedValue(tokenResponse("ya29.first"));
    vi.stubGlobal("fetch", fetchMock);

    const access = await getDriveAccess(1_700_000_000_000);

    expect(access).toEqual({ token: "ya29.first", expiresAtMs: 1_700_000_000_000 + 3_600_000 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(init.method).toBe("POST");
    const body = new URLSearchParams(init.body as string);
    expect(body.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(body.get("assertion")?.split(".")).toHaveLength(3);
  });

  it("reuses a token while at least 15 minutes remain, then mints a new one", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(tokenResponse("ya29.first"))
      .mockResolvedValueOnce(tokenResponse("ya29.second"));
    vi.stubGlobal("fetch", fetchMock);
    const t0 = 1_700_000_000_000;

    expect((await getDriveAccess(t0))?.token).toBe("ya29.first");
    expect((await getDriveAccess(t0 + 44 * 60_000))?.token).toBe("ya29.first");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await getDriveAccess(t0 + 46 * 60_000))?.token).toBe("ya29.second");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("is null when the account is not configured, without calling Google", async () => {
    vi.stubEnv("DRIVE_SERVICE_ACCOUNT_JSON", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await getDriveAccess()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is null when Google refuses or the network fails, and does not cache the failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 400 }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(tokenResponse("ya29.ok"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getDriveAccess()).toBeNull();
    expect(await getDriveAccess()).toBeNull();
    expect((await getDriveAccess())?.token).toBe("ya29.ok");
  });

  it("is null for an unusable response body", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    expect(await getDriveAccess()).toBeNull();
  });

  it("logs only a fixed message with Google's status and error code, never secrets", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }),
        ),
    );
    expect(await getDriveAccess()).toBeNull();
    const text = JSON.stringify(logged.mock.calls);
    expect(text).toContain("400");
    expect(text).toContain("invalid_grant");
    expect(text).not.toContain("PRIVATE KEY");
    expect(text).not.toContain(account.client_email);
  });

  it("names a key file that is set but unusable, without printing it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("DRIVE_SERVICE_ACCOUNT_JSON", '{"private_key": "broken');
    expect(await getDriveAccess()).toBeNull();
    expect(JSON.stringify(logged.mock.calls)).not.toContain("broken");
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it("makes one call to Google for requests that arrive together", async () => {
    const fetchMock = vi.fn().mockResolvedValue(tokenResponse("ya29.shared"));
    vi.stubGlobal("fetch", fetchMock);
    const [a, b, c] = await Promise.all([getDriveAccess(), getDriveAccess(), getDriveAccess()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect([a?.token, b?.token, c?.token]).toEqual(["ya29.shared", "ya29.shared", "ya29.shared"]);
  });
});
