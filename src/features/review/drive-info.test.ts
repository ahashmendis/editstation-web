import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const getDriveAccess = vi.fn();
vi.mock("./drive-token", () => ({ getDriveAccess: () => getDriveAccess() }));

import { getDriveFileInfo, parseDriveFileInfo } from "./drive-info";

afterEach(() => {
  vi.restoreAllMocks();
  getDriveAccess.mockReset();
});

describe("parseDriveFileInfo", () => {
  it("reads the length of a video", () => {
    expect(
      parseDriveFileInfo({
        mimeType: "video/mp4",
        videoMediaMetadata: { durationMillis: "13844" },
      }),
    ).toEqual({ status: "video", durationMs: 13844 });
  });

  it("leaves the length empty when Drive has not read it yet or it is out of range", () => {
    expect(parseDriveFileInfo({ mimeType: "video/mp4" })).toEqual({
      status: "video",
      durationMs: null,
    });
    for (const durationMillis of ["0", "-5", "1.5", "abc", "86400001", null]) {
      expect(
        parseDriveFileInfo({ mimeType: "video/mp4", videoMediaMetadata: { durationMillis } }),
      ).toEqual({
        status: "video",
        durationMs: null,
      });
    }
  });

  it("refuses files that are not videos and ignores junk", () => {
    expect(parseDriveFileInfo({ mimeType: "application/pdf" })).toEqual({ status: "not_video" });
    expect(parseDriveFileInfo(null)).toEqual({ status: "unavailable" });
    expect(parseDriveFileInfo({})).toEqual({ status: "unavailable" });
  });
});

describe("getDriveFileInfo", () => {
  it("does not ask Drive when it is not set up", async () => {
    getDriveAccess.mockResolvedValue(null);
    const fetchMock = vi.spyOn(globalThis, "fetch");
    expect(await getDriveFileInfo("abc")).toEqual({ status: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the token in a header, never in the address", async () => {
    getDriveAccess.mockResolvedValue({ token: "ya29.T", expiresAtMs: 0 });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({ mimeType: "video/mp4", videoMediaMetadata: { durationMillis: "5000" } }),
        ),
      );
    expect(await getDriveFileInfo("file-1")).toEqual({ status: "video", durationMs: 5000 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain("ya29");
    expect((init as RequestInit).headers).toEqual({ Authorization: "Bearer ya29.T" });
  });

  it("maps 403 and 404 to unreadable, other failures to unavailable", async () => {
    getDriveAccess.mockResolvedValue({ token: "t", expiresAtMs: 0 });
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    expect(await getDriveFileInfo("x")).toEqual({ status: "unreadable" });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 403 }));
    expect(await getDriveFileInfo("x")).toEqual({ status: "unreadable" });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    expect(await getDriveFileInfo("x")).toEqual({ status: "unavailable" });
    fetchMock.mockRejectedValueOnce(new Error("network"));
    expect(await getDriveFileInfo("x")).toEqual({ status: "unavailable" });
  });
});
