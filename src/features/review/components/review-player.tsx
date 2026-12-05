"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/features/authentication/components/form-parts";
import { initialFormState } from "@/features/authentication/schemas";
import { cn } from "@/lib/utils";

import { addReviewCommentAction, refreshPlaybackAction } from "../actions";
import { clusterMarkers } from "../markers";
import { COMMENT_MAX, LABEL_MAX, type ReviewComment } from "../schemas";
import {
  formatClock,
  formatFrames,
  formatTimecode,
  parseTimecode,
  type FrameRate,
} from "../timecode";

type MediaState = "loading" | "ready" | "error" | "not_configured";

const SEEK_STEP_MS = 5000;

function mediaErrorMessage(code: number | undefined): string {
  switch (code) {
    case 2:
      return "The video stopped loading because of a network problem. Check your connection and try again.";
    case 3:
      return "This video's format cannot be played in your browser. Try another browser, or let the studio know.";
    default:
      // 4 (source not supported) is also what a missing, moved or unshared file produces.
      return "This video could not be played. It may have been moved or is no longer shared, or your browser does not support its format. Please let the studio know.";
  }
}

/**
 * EDITSTATION's own review player: HTML5 video, play and pause, time, scrubber, comment markers
 * (click to seek), and a comment composer that captures the moment. Works without the video too
 * (not configured, or it failed to load): the time can then be typed. Mobile first: player, then
 * timeline, then composer and comments in one column.
 */
export function ReviewPlayer({
  token,
  playbackUrl,
  expiresAtMs,
  durationMs: knownDurationMs,
  fps,
  comments,
  acceptingComments,
}: {
  token: string;
  /** Null when the video is not configured (e.g. no Drive service account on this server). */
  playbackUrl: string | null;
  /** When the access inside playbackUrl ends (Drive), or null when it does not expire. */
  expiresAtMs: number | null;
  durationMs: number | null;
  fps: FrameRate | null;
  comments: ReviewComment[];
  acceptingComments: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // The address in use. The page passes the first one; before its access ends the player fetches
  // a fresh one and carries on from the same moment, so a long review never stops mid-video.
  const [source, setSource] = useState({ url: playbackUrl, expiresAtMs });
  const resumeRef = useRef<{ ms: number; play: boolean } | null>(null);
  const [media, setMedia] = useState<MediaState>(playbackUrl ? "loading" : "not_configured");
  const [errorCode, setErrorCode] = useState<number | undefined>();
  const [buffering, setBuffering] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [videoDurationMs, setVideoDurationMs] = useState<number | null>(null);

  const sorted = useMemo(
    () =>
      [...comments].sort(
        (a, b) => a.position_ms - b.position_ms || a.created_at.localeCompare(b.created_at),
      ),
    [comments],
  );
  const durationMs =
    videoDurationMs ??
    knownDurationMs ??
    (sorted.length > 0 ? sorted[sorted.length - 1].position_ms + 1000 : null);

  const seek = useCallback((ms: number) => {
    const target = Math.max(0, Math.round(ms));
    setCurrentMs(target);
    const video = videoRef.current;
    if (video && video.readyState > 0) video.currentTime = target / 1000;
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || media !== "ready") return;
    if (video.paused) {
      void video.play().catch(() => {
        // Autoplay policies or a failed load: the error event shows a message if it matters.
      });
    } else {
      video.pause();
    }
  }, [media]);

  // ---------------------------------------------------------------------------
  // Composer time: follows the player until the reviewer starts writing or types a time.
  // ---------------------------------------------------------------------------
  const [state, formAction, pending] = useActionState(addReviewCommentAction, initialFormState);
  const [follow, setFollow] = useState(true);
  const [timeText, setTimeText] = useState("");
  const [seenState, setSeenState] = useState(state);
  if (seenState !== state) {
    setSeenState(state);
    if (state.status === "success") setFollow(true);
  }
  const shownTime = follow ? formatTimecode(currentMs) : timeText;
  const parsedTime = parseTimecode(shownTime);
  // The real length: from the video, else what the studio entered (the server checks the latter).
  const lengthMs = videoDurationMs ?? knownDurationMs;
  const timeError =
    parsedTime === null
      ? "Enter a time like 1:05 or 00:01:05.200."
      : lengthMs !== null && parsedTime > lengthMs + 1000
        ? "This time is after the end of the video."
        : null;

  // Markers closer than a tap target are grouped (every comment stays in the list below).
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const observer = new ResizeObserver(([entry]) => setTrackWidth(entry.contentRect.width));
    observer.observe(track);
    return () => observer.disconnect();
  }, []);
  const clusters = useMemo(
    () =>
      durationMs !== null && durationMs > 0
        ? clusterMarkers(
            sorted.map((c) => ({ id: c.id, positionMs: c.position_ms })),
            durationMs,
            trackWidth,
          )
        : [],
    [sorted, durationMs, trackWidth],
  );
  const commentNumber = new Map(sorted.map((c, index) => [c.id, index + 1]));

  // One always-present live region, so screen readers announce each change of state.
  const statusText =
    media === "not_configured"
      ? "The video is not set up on this site yet, so it cannot play here. You can still leave comments by typing the time. Please let the studio know."
      : media === "error"
        ? mediaErrorMessage(errorCode)
        : media === "loading"
          ? "Loading video…"
          : buffering
            ? "Buffering…"
            : "";

  const freezeTime = () => {
    if (follow) {
      setTimeText(formatTimecode(currentMs));
      setFollow(false);
    }
  };

  const onPlayerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === " " || event.key === "k") {
      event.preventDefault();
      togglePlay();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      seek(currentMs - SEEK_STEP_MS);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      seek(Math.min(currentMs + SEEK_STEP_MS, durationMs ?? Number.MAX_SAFE_INTEGER));
    }
  };

  // Asks for a fresh address. "new": swapped in, and the viewer's place is kept; "same": the server
  // still had the same one (only the expiry is updated); "failed": none could be fetched.
  const urlRef = useRef(playbackUrl);
  const renewSource = useCallback(async (): Promise<"new" | "same" | "failed"> => {
    const next = await refreshPlaybackAction(token).catch(() => null);
    if (!next?.url) return "failed";
    if (next.url === urlRef.current) {
      setSource((current) => ({ ...current, expiresAtMs: next.expiresAtMs }));
      return "same";
    }
    const video = videoRef.current;
    if (video)
      resumeRef.current = { ms: Math.round(video.currentTime * 1000), play: !video.paused };
    urlRef.current = next.url;
    setSource({ url: next.url, expiresAtMs: next.expiresAtMs });
    return "new";
  }, [token]);

  // Renew a few minutes before the access ends (never sooner than every 30 seconds). A failed
  // renewal is tried again, up to 5 times in a row (a withdrawn link never succeeds).
  const [renewTry, setRenewTry] = useState(0);
  useEffect(() => {
    if (source.expiresAtMs === null || renewTry >= 5) return;
    const wait = Math.max(30_000, source.expiresAtMs - Date.now() - 3 * 60_000);
    const timer = window.setTimeout(async () => {
      const result = await renewSource();
      setRenewTry((tries) => (result === "failed" ? tries + 1 : 0));
    }, wait);
    return () => window.clearTimeout(timer);
  }, [source.expiresAtMs, renewTry, renewSource]);

  // Media listeners. The page renders the player with a key for the video itself, so another
  // video mounts a fresh player (all media state reset) instead of reusing this one.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source.url) return;
    const onLoaded = () => {
      setMedia("ready");
      setVideoDurationMs(
        Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : null,
      );
      const resume = resumeRef.current;
      if (resume) {
        resumeRef.current = null;
        video.currentTime = resume.ms / 1000;
        if (resume.play) void video.play().catch(() => {});
      }
    };
    const onTime = () => setCurrentMs(Math.round(video.currentTime * 1000));
    const onError = () => {
      setErrorCode(video.error?.code);
      setMedia("error");
      setBuffering(false);
      setPlaying(false);
    };
    const onWaiting = () => setBuffering(true);
    const onPlaying = () => {
      setBuffering(false);
      setPlaying(true);
    };
    const onPause = () => setPlaying(false);
    const onCanPlay = () => setBuffering(false);
    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("durationchange", onLoaded);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("seeked", onTime);
    video.addEventListener("error", onError);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onPause);
    video.addEventListener("canplay", onCanPlay);
    // The element may have finished loading (or failed) before this effect ran.
    if (video.error) onError();
    else if (video.readyState > 0) onLoaded();
    return () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("durationchange", onLoaded);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("seeked", onTime);
      video.removeEventListener("error", onError);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onPause);
      video.removeEventListener("canplay", onCanPlay);
    };
  }, [source.url]);

  // "Try again" first asks for a fresh address (an expired one is the usual cause on a long page).
  const retry = async () => {
    const video = videoRef.current;
    if (!video) return;
    setMedia("loading");
    setErrorCode(undefined);
    // A new address reloads the video by itself; the same one (or none) needs an explicit reload.
    if ((await renewSource()) !== "new") video.load();
  };

  const frames = formatFrames(currentMs, fps);

  return (
    <div className="grid gap-6">
      {/* Player */}
      <section aria-label="Video player" className="grid gap-3">
        <div
          tabIndex={0}
          onKeyDown={onPlayerKeyDown}
          aria-label="Video. Space plays or pauses, the arrow keys move 5 seconds."
          className="focus-visible:ring-ring relative aspect-video w-full overflow-hidden rounded-xl border bg-black focus-visible:ring-2 focus-visible:outline-none"
        >
          {source.url ? (
            <video
              ref={videoRef}
              src={source.url}
              preload="metadata"
              playsInline
              onClick={togglePlay}
              className="size-full object-contain"
            >
              Your browser cannot play this video.
            </video>
          ) : null}
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-4 text-center text-sm">
            <div
              className={cn(
                "bg-background/90 text-foreground pointer-events-auto grid max-w-sm justify-items-center gap-3 rounded-lg p-4",
                statusText === "" && "hidden",
              )}
            >
              {/* Visual copy; the always-present live region below is what is announced. */}
              <p aria-hidden="true">{statusText}</p>
              {media === "error" ? (
                <Button type="button" variant="secondary" size="sm" onClick={retry}>
                  <RotateCcw aria-hidden /> Try again
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {statusText}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            size="icon-lg"
            onClick={togglePlay}
            disabled={media !== "ready"}
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          </Button>
          <p className="text-sm tabular-nums" aria-live="off">
            <span className="sr-only">Current time </span>
            {formatClock(currentMs)}
            <span className="text-muted-foreground">
              {" / "}
              <span className="sr-only">duration </span>
              {durationMs === null ? "–:––" : formatClock(durationMs)}
            </span>
          </p>
          {frames ? (
            <p className="text-muted-foreground text-xs tabular-nums">
              <span className="sr-only">Frame timecode </span>
              {frames}
            </p>
          ) : null}
        </div>
      </section>

      {/* Timeline: scrubber with comment markers */}
      <section aria-label="Timeline" className="grid gap-2">
        <div ref={trackRef} className="relative pt-6">
          {clusters.length > 0 ? (
            <ol aria-label="Comment markers" className="absolute inset-x-0 top-0 h-6">
              {clusters.map((cluster) => {
                const first = commentNumber.get(cluster.ids[0]) ?? 0;
                const count = cluster.ids.length;
                const label =
                  count === 1
                    ? `Comment ${first} at ${formatTimecode(cluster.positionMs)}: go to this moment`
                    : `Comments ${first} to ${first + count - 1}, from ${formatTimecode(cluster.positionMs)} to ${formatTimecode(cluster.lastPositionMs)}: go to the first`;
                return (
                  <li
                    key={cluster.key}
                    className="absolute top-0 -translate-x-1/2"
                    style={{ left: `${cluster.leftPercent}%` }}
                  >
                    <button
                      type="button"
                      onClick={() => seek(cluster.positionMs)}
                      aria-label={label}
                      title={label}
                      data-review-marker=""
                      className="focus-visible:ring-ring grid h-6 min-w-4 place-items-center rounded-sm focus-visible:ring-2 focus-visible:outline-none"
                    >
                      {count === 1 ? (
                        <span aria-hidden className="bg-primary block h-4 w-1.5 rounded-full" />
                      ) : (
                        <span
                          aria-hidden
                          className="bg-primary text-primary-foreground grid h-5 min-w-4 place-items-center rounded-full px-0.5 text-xs font-semibold tabular-nums"
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : null}
          <input
            type="range"
            aria-label="Seek"
            min={0}
            max={durationMs ?? 0}
            step={100}
            value={Math.min(currentMs, durationMs ?? 0)}
            aria-valuetext={formatTimecode(currentMs)}
            disabled={media !== "ready" || durationMs === null}
            onChange={(e) => seek(Number(e.target.value))}
            className="accent-primary block w-full"
          />
        </div>
        <p className="text-muted-foreground text-xs">
          {sorted.length === 0
            ? "Your comments will appear as markers on the timeline."
            : `${sorted.length} comment${sorted.length === 1 ? "" : "s"} on the timeline. Select a marker to jump to it.`}
        </p>
      </section>

      {/* Composer */}
      {acceptingComments ? (
        <section aria-labelledby="add-comment-heading" className="grid gap-3">
          <h2 id="add-comment-heading" className="text-lg font-semibold">
            Add a comment
          </h2>
          <form action={formAction} className="grid gap-4" noValidate>
            <FormMessage state={state} />
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="positionMs" value={parsedTime ?? ""} />
            <div className="grid gap-2">
              <Label htmlFor="review-time">Moment in the video</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="review-time"
                  value={shownTime}
                  inputMode="decimal"
                  autoComplete="off"
                  className="w-40 tabular-nums"
                  aria-invalid={timeError || state.fieldErrors?.positionMs ? true : undefined}
                  aria-describedby="review-time-note"
                  onChange={(e) => {
                    setTimeText(e.target.value);
                    setFollow(false);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setTimeText(formatTimecode(currentMs));
                    setFollow(false);
                  }}
                >
                  Use current time
                </Button>
              </div>
              <p
                id="review-time-note"
                className={cn(
                  "text-sm",
                  timeError || state.fieldErrors?.positionMs
                    ? "text-destructive"
                    : "text-muted-foreground",
                )}
              >
                {timeError ??
                  state.fieldErrors?.positionMs?.[0] ??
                  (follow
                    ? "Follows the video. It stops when you start writing, so pause at the moment you mean."
                    : "Fixed for this comment. Choose “Use current time” to pick up the video's time again.")}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="review-body">Comment</Label>
              <Textarea
                id="review-body"
                name="body"
                rows={4}
                maxLength={COMMENT_MAX}
                required
                defaultValue={state.status === "error" ? state.values?.body : undefined}
                aria-invalid={state.fieldErrors?.body ? true : undefined}
                aria-describedby="review-body-note"
                onFocus={() => {
                  videoRef.current?.pause();
                  freezeTime();
                }}
              />
              <p
                id="review-body-note"
                className={cn(
                  "text-sm",
                  state.fieldErrors?.body ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {state.fieldErrors?.body?.[0] ??
                  `What should change at this moment? Up to ${COMMENT_MAX.toLocaleString("en")} characters.`}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="review-label">Your name (optional)</Label>
              <Input
                id="review-label"
                name="reviewerLabel"
                maxLength={LABEL_MAX}
                autoComplete="name"
                defaultValue={state.values?.reviewerLabel}
                aria-invalid={state.fieldErrors?.reviewerLabel ? true : undefined}
                aria-describedby="review-label-note"
              />
              <p
                id="review-label-note"
                className={cn(
                  "text-sm",
                  state.fieldErrors?.reviewerLabel ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {state.fieldErrors?.reviewerLabel?.[0] ??
                  "Shown with your comments so the studio knows who wrote them."}
              </p>
            </div>
            <Button
              type="submit"
              className="justify-self-start"
              disabled={pending || parsedTime === null}
            >
              {pending ? "Adding…" : `Add comment at ${formatClock(parsedTime ?? 0)}`}
            </Button>
          </form>
        </section>
      ) : (
        <p role="status" className="bg-muted rounded-lg p-3 text-sm">
          This review is closed to new comments. You can still watch the video and read your
          comments.
        </p>
      )}

      {/* Comments */}
      <section aria-labelledby="comments-heading" className="grid gap-3">
        <h2 id="comments-heading" className="text-lg font-semibold">
          Your comments
        </h2>
        {sorted.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No comments yet. Pause the video where something should change and write what you need.
          </p>
        ) : (
          <ol className="divide-y rounded-lg border" aria-label="Comments in time order">
            {sorted.map((c) => (
              <li key={c.id} className="grid gap-1 p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto px-0 tabular-nums"
                    onClick={() => seek(c.position_ms)}
                    aria-label={`Go to ${formatTimecode(c.position_ms)}`}
                  >
                    {formatTimecode(c.position_ms)}
                  </Button>
                  {c.reviewer_label ? (
                    <span className="text-muted-foreground min-w-0 text-xs break-words">
                      {c.reviewer_label}
                    </span>
                  ) : null}
                </div>
                <p className="text-sm break-words whitespace-pre-wrap">{c.body}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
