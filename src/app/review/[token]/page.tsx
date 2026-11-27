import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { ReviewPlayer } from "@/features/review/components/review-player";
import { getReview } from "@/features/review/queries";
import { formatTimecode } from "@/features/review/timecode";
import { driveApiKeyFromEnv, playbackFor, toVideoSource } from "@/features/review/video-source";

// Per-request: the token is checked by the database on every load (expiry and revocation apply at
// once); nothing here is cached or prerendered.
export default function ReviewPage({ params }: PageProps<"/review/[token]">) {
  return (
    <main className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8">
      <Suspense fallback={<Loading />}>
        <ReviewContent params={params} />
      </Suspense>
    </main>
  );
}

function Unavailable({ title, message }: { title: string; message: string }) {
  return (
    <section role="status" className="grid gap-2 rounded-xl border p-6">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground text-sm">{message}</p>
    </section>
  );
}

const deadlineFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Colombo",
});

async function ReviewContent({ params }: { params: PageProps<"/review/[token]">["params"] }) {
  const { token } = await params;
  const result = await getReview(token);
  if (result.status === "invalid") {
    return (
      <Unavailable
        title="This review link is not available"
        message="It may have expired or been withdrawn. Please ask the studio for a new link."
      />
    );
  }
  if (result.status === "error") {
    return (
      <Unavailable
        title="Something went wrong"
        message="The review could not be loaded. Please reload the page in a moment."
      />
    );
  }

  const { review } = result;
  const source = toVideoSource(review.video.provider, review.video.ref);
  const playback = source ? playbackFor(source, driveApiKeyFromEnv()) : null;
  const deadline = review.review_deadline ? new Date(review.review_deadline) : null;

  return (
    <>
      <header className="grid gap-1">
        <p className="text-muted-foreground text-xs font-medium tracking-widest uppercase">
          Video review
        </p>
        <h1 className="text-2xl font-semibold tracking-tight break-words">{review.title}</h1>
        <p className="text-muted-foreground text-sm">
          Version {review.version_number}
          {review.version_label ? ` · ${review.version_label}` : ""}
          {review.duration_ms ? ` · ${formatTimecode(review.duration_ms).slice(0, 8)}` : ""}
        </p>
        {deadline ? (
          <p className="text-sm">
            Please send your comments by{" "}
            <time dateTime={deadline.toISOString()}>{deadlineFormat.format(deadline)}</time> (Sri
            Lanka time).
          </p>
        ) : null}
      </header>

      {review.instructions ? (
        <section aria-label="Instructions from the studio" className="bg-muted rounded-lg p-4">
          <p className="text-sm break-words whitespace-pre-wrap">{review.instructions}</p>
        </section>
      ) : null}

      <ReviewPlayer
        key={playback?.ok ? playback.url : "no-video"}
        token={token}
        playbackUrl={playback?.ok ? playback.url : null}
        durationMs={review.duration_ms}
        fps={review.fps}
        comments={review.comments}
        acceptingComments={review.accepting_comments}
      />
    </>
  );
}
