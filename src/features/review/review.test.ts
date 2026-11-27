import { afterEach, describe, expect, it, vi } from "vitest";

import { reviewCommentSchema, reviewViewSchema, createReviewSessionSchema } from "./schemas";
import {
  clampMs,
  formatClock,
  formatFrames,
  formatTimecode,
  frameAt,
  nominalFps,
  parseTimecode,
} from "./timecode";
import {
  driveApiKeyFromEnv,
  parseDirectVideoUrl,
  parseDriveFileId,
  parseVideoInput,
  playbackFor,
  toVideoSource,
} from "./video-source";

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz_-012";

describe("timecode", () => {
  it("formats milliseconds as HH:MM:SS.mmm", () => {
    expect(formatTimecode(0)).toBe("00:00:00.000");
    expect(formatTimecode(65_200)).toBe("00:01:05.200");
    expect(formatTimecode(3_723_004)).toBe("01:02:03.004");
    expect(formatTimecode(-5)).toBe("00:00:00.000");
    expect(formatTimecode(Number.NaN)).toBe("00:00:00.000");
    expect(formatTimecode(1234.9)).toBe("00:00:01.234");
  });

  it("formats a short clock", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65_999)).toBe("1:05");
    expect(formatClock(3_723_000)).toBe("1:02:03");
  });

  it("clamps to the database bound", () => {
    expect(clampMs(90_000_000)).toBe(86_400_000);
    expect(clampMs(Infinity)).toBe(0);
  });

  it("parses typed times", () => {
    expect(parseTimecode("65")).toBe(65_000);
    expect(parseTimecode("65.5")).toBe(65_500);
    expect(parseTimecode("1:05")).toBe(65_000);
    expect(parseTimecode(" 01:05.2 ")).toBe(65_200);
    expect(parseTimecode("00:01:05.200")).toBe(65_200);
    expect(parseTimecode("1:02:03.004")).toBe(3_723_004);
    expect(parseTimecode("24:00:00")).toBe(86_400_000);
  });

  it("rejects malformed or out-of-range times", () => {
    for (const bad of [
      "",
      "abc",
      "1:60",
      "1:61:00",
      "-1",
      "1:2:3:4",
      "1.2.3",
      "24:00:01",
      "1:05.1234",
    ]) {
      expect(parseTimecode(bad), bad).toBeNull();
    }
  });

  it("round-trips format and parse", () => {
    for (const ms of [0, 1, 999, 59_999, 65_200, 3_599_999, 86_400_000]) {
      expect(parseTimecode(formatTimecode(ms))).toBe(ms);
    }
  });

  it("shows frames only when the frame rate is known", () => {
    expect(formatFrames(65_200, null)).toBeNull();
    expect(formatFrames(65_200, { num: 0, den: 1 })).toBeNull();
    expect(formatFrames(65_200, { num: 25, den: 1 })).toBe("00:01:05:05");
    expect(formatFrames(1000, { num: 24, den: 1 })).toBe("00:00:01:00");
    expect(formatFrames(999, { num: 24, den: 1 })).toBe("00:00:00:23");
    expect(nominalFps({ num: 24000, den: 1001 })).toBe(24);
    expect(nominalFps({ num: 30000, den: 1001 })).toBe(30);
    // 23.976: frame counted at the real rate.
    expect(frameAt(1001, { num: 24000, den: 1001 })).toBe(24);
  });
});

describe("Drive file id parsing", () => {
  it.each([
    [`https://drive.google.com/file/d/${ID}/view?usp=sharing`],
    [`https://drive.google.com/file/d/${ID}/view`],
    [`https://drive.google.com/file/d/${ID}/preview`],
    [`https://drive.google.com/file/d/${ID}/edit?usp=drive_link`],
    [`https://drive.google.com/file/d/${ID}`],
    [`https://drive.google.com/open?id=${ID}`],
    [`https://drive.google.com/uc?id=${ID}&export=download`],
    [`https://drive.google.com/uc?export=download&id=${ID}`],
    [`https://drive.google.com/u/0/uc?id=${ID}&export=download`],
    [`https://drive.usercontent.google.com/download?id=${ID}&export=download`],
    [`https://docs.google.com/file/d/${ID}/edit`],
    [`  https://DRIVE.GOOGLE.COM/file/d/${ID}/view  `],
    [ID],
    [`  ${ID}  `],
  ])("accepts %s", (input) => {
    expect(parseDriveFileId(input)).toBe(ID);
  });

  it.each([
    [`https://drive.google.com/drive/folders/${ID}`],
    [`https://drive.google.com/drive/u/0/folders/${ID}?usp=sharing`],
    [`https://drive.google.com/folders/${ID}`],
    [`https://drive.google.com/drive/my-drive`],
    [`https://docs.google.com/document/d/${ID}/edit`],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit`],
    [`http://drive.google.com/file/d/${ID}/view`],
    [`https://drive.google.com.evil.example/file/d/${ID}/view`],
    [`https://evil.example/file/d/${ID}/view`],
    [`https://evil.example/open?id=${ID}`],
    [`https://user:pass@drive.google.com/file/d/${ID}/view`],
    [`https://drive.google.com:8443/file/d/${ID}/view`],
    [`https://drive.google.com/file/x/${ID}/view`],
    [`https://drive.google.com/file/d/short/view`],
    [`https://drive.google.com/open?id=bad id!`],
    [`https://drive.google.com/open`],
    ["javascript:alert(1)"],
    ["short"],
    ["has spaces in it but long enough"],
    [""],
  ])("refuses %s", (input) => {
    expect(parseDriveFileId(input)).toBeNull();
  });

  it("validates per provider with a clear message", () => {
    expect(parseVideoInput("gdrive", `https://drive.google.com/file/d/${ID}/view`)).toEqual({
      ok: true,
      ref: ID,
    });
    const folder = parseVideoInput("gdrive", `https://drive.google.com/drive/folders/${ID}`);
    expect(folder.ok).toBe(false);
    expect(parseVideoInput("direct", "https://cdn.example.com/review.mp4")).toEqual({
      ok: true,
      ref: "https://cdn.example.com/review.mp4",
    });
    expect(parseVideoInput("direct", "http://cdn.example.com/review.mp4").ok).toBe(false);
  });

  it("accepts only https direct links without credentials", () => {
    expect(parseDirectVideoUrl("https://cdn.example.com/a.mp4")).toBe(
      "https://cdn.example.com/a.mp4",
    );
    expect(parseDirectVideoUrl("https://u:p@cdn.example.com/a.mp4")).toBeNull();
    expect(parseDirectVideoUrl("data:video/mp4;base64,AAAA")).toBeNull();
    expect(parseDirectVideoUrl("https://cdn.example.com/a b.mp4")).toBeNull();
  });

  it("maps stored values back to a source, refusing unknown ones", () => {
    expect(toVideoSource("gdrive", ID)).toEqual({ provider: "gdrive", fileId: ID });
    expect(toVideoSource("direct", "https://cdn.example.com/a.mp4")).toEqual({
      provider: "direct",
      url: "https://cdn.example.com/a.mp4",
    });
    expect(toVideoSource("youtube", ID)).toBeNull();
    expect(toVideoSource("gdrive", "bad/id")).toBeNull();
  });
});

describe("playback adapters", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("builds the official Drive API URL with the public key", () => {
    expect(playbackFor({ provider: "gdrive", fileId: ID }, "AIzaTestKey")).toEqual({
      ok: true,
      url: `https://www.googleapis.com/drive/v3/files/${ID}?alt=media&key=AIzaTestKey`,
    });
  });

  it("reports 'not configured' without a key", () => {
    expect(playbackFor({ provider: "gdrive", fileId: ID }, undefined)).toEqual({
      ok: false,
      reason: "not_configured",
    });
    expect(playbackFor({ provider: "gdrive", fileId: ID }, "  ")).toEqual({
      ok: false,
      reason: "not_configured",
    });
  });

  it("plays direct links as they are", () => {
    expect(
      playbackFor({ provider: "direct", url: "https://cdn.example.com/a.mp4" }, undefined),
    ).toEqual({
      ok: true,
      url: "https://cdn.example.com/a.mp4",
    });
  });

  it("reads only the public Drive key from the environment, never server secrets", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "server-secret-value");
    vi.stubEnv("CRON_SECRET", "cron-secret-value");
    vi.stubEnv("NEXT_PUBLIC_DRIVE_API_KEY", "");
    expect(driveApiKeyFromEnv()).toBeUndefined();
    vi.stubEnv("NEXT_PUBLIC_DRIVE_API_KEY", "AIzaPublicKey");
    const playback = playbackFor({ provider: "gdrive", fileId: ID }, driveApiKeyFromEnv());
    expect(playback.ok && playback.url).toContain("key=AIzaPublicKey");
    expect(JSON.stringify(playback)).not.toContain("server-secret-value");
    expect(JSON.stringify(playback)).not.toContain("cron-secret-value");
  });
});

describe("review schemas", () => {
  const token = "A".repeat(43);

  it("accepts a valid comment and trims it", () => {
    const parsed = reviewCommentSchema.parse({
      token,
      positionMs: "5000",
      body: "  Cut here  ",
      reviewerLabel: "  ",
    });
    expect(parsed).toEqual({ token, positionMs: 5000, body: "Cut here", reviewerLabel: null });
  });

  it("rejects bad tokens, times, bodies and names", () => {
    const base = { token, positionMs: "0", body: "Hi", reviewerLabel: "" };
    expect(reviewCommentSchema.safeParse({ ...base, token: "short" }).success).toBe(false);
    expect(reviewCommentSchema.safeParse({ ...base, positionMs: "-1" }).success).toBe(false);
    expect(reviewCommentSchema.safeParse({ ...base, positionMs: "1.5" }).success).toBe(false);
    expect(reviewCommentSchema.safeParse({ ...base, positionMs: "86400001" }).success).toBe(false);
    expect(reviewCommentSchema.safeParse({ ...base, positionMs: "abc" }).success).toBe(false);
    expect(reviewCommentSchema.safeParse({ ...base, body: "   " }).success).toBe(false);
    expect(reviewCommentSchema.safeParse({ ...base, body: "x".repeat(2001) }).success).toBe(false);
    expect(reviewCommentSchema.safeParse({ ...base, body: "x".repeat(2000) }).success).toBe(true);
    expect(reviewCommentSchema.safeParse({ ...base, reviewerLabel: "n".repeat(81) }).success).toBe(
      false,
    );
  });

  it("parses the reviewer view and drops unknown keys", () => {
    const view = reviewViewSchema.parse({
      title: "Launch film",
      version_number: 2,
      version_label: null,
      video: { provider: "gdrive", ref: ID },
      duration_ms: null,
      fps: { num: 25, den: 1 },
      review_deadline: null,
      instructions: null,
      accepting_comments: true,
      comments: [],
      editor_id: "should not survive",
    });
    expect(view).not.toHaveProperty("editor_id");
  });

  it("validates the admin session form", () => {
    const input = {
      projectId: "11111111-1111-4111-8111-111111111111",
      submissionId: "22222222-2222-4222-8222-222222222222",
      provider: "gdrive",
      videoLink: "x",
      versionLabel: "",
      instructions: "",
      reviewDeadline: "",
      duration: "3:25",
      frameRate: "24000/1001",
    };
    const parsed = createReviewSessionSchema.parse(input);
    expect(parsed.duration).toBe(205_000);
    expect(parsed.frameRate).toEqual({ num: 24000, den: 1001 });
    expect(parsed.versionLabel).toBeNull();
    expect(createReviewSessionSchema.safeParse({ ...input, frameRate: "13/1" }).success).toBe(
      false,
    );
    expect(createReviewSessionSchema.safeParse({ ...input, duration: "0" }).success).toBe(false);
    expect(createReviewSessionSchema.safeParse({ ...input, provider: "youtube" }).success).toBe(
      false,
    );
    expect(createReviewSessionSchema.safeParse({ ...input, reviewDeadline: "soon" }).success).toBe(
      false,
    );
  });
});
