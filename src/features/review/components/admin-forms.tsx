"use client";

import { useActionState, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/features/authentication/components/form-parts";
import { initialFormState, type FormState } from "@/features/authentication/schemas";
import { selectClassName } from "@/features/projects/components/select-class";
import { cn } from "@/lib/utils";

import {
  createReviewLinkAction,
  createReviewSessionAction,
  type ReviewLinkFormState,
} from "../admin-actions";
import { FRAME_RATES } from "../schemas";
import { PROVIDER_LABEL, VIDEO_PROVIDERS, type VideoProvider } from "../video-source";

// Admin forms for the "Video review" card. Typed text is kept when the server refuses it; messages
// come only from Zod or userMessageFromDbError. Ids are unique per record (several forms per page).

function Field({
  id,
  name,
  label,
  hint,
  state,
  children,
}: {
  id: string;
  name: string;
  label: string;
  hint: string;
  state: FormState;
  children: (props: {
    id: string;
    name: string;
    "aria-invalid"?: true;
    "aria-describedby": string;
  }) => ReactNode;
}) {
  const error = state.fieldErrors?.[name]?.[0];
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children({
        id,
        name,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": `${id}-note`,
      })}
      <p
        id={`${id}-note`}
        className={cn("text-sm", error ? "text-destructive" : "text-muted-foreground")}
      >
        {error ?? hint}
      </p>
    </div>
  );
}

const kept = (state: FormState, name: string) =>
  state.status === "error" ? state.values?.[name] : undefined;

/** Start a review of one submitted version. */
export function CreateReviewSessionForm({
  projectId,
  versions,
}: {
  projectId: string;
  versions: { id: string; version: number; hasOpenReview: boolean }[];
}) {
  const [state, action, pending] = useActionState(createReviewSessionAction, initialFormState);
  const [provider, setProvider] = useState<VideoProvider>("gdrive");
  // The deadline is typed in local time; the server receives an ISO instant.
  const [deadlineLocal, setDeadlineLocal] = useState("");
  // A half-typed or invalid date must not throw (toISOString on an invalid Date does): send the
  // raw text instead, which the server refuses with a field message.
  const deadlineDate = deadlineLocal ? new Date(deadlineLocal) : null;
  const deadlineIso =
    deadlineDate === null
      ? ""
      : Number.isNaN(deadlineDate.getTime())
        ? deadlineLocal
        : deadlineDate.toISOString();
  const p = `review-new-${projectId}`;

  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="reviewDeadline" value={deadlineIso} />
      <Field
        id={`${p}-version`}
        name="submissionId"
        label="Version to review"
        hint="Comments always stay with this version. A new version gets its own review."
        state={state}
      >
        {(props) => (
          <select
            {...props}
            className={selectClassName}
            defaultValue={kept(state, "submissionId") ?? versions.find((v) => !v.hasOpenReview)?.id}
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id} disabled={v.hasOpenReview}>
                Version {v.version}
                {v.hasOpenReview ? " (review open)" : ""}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        id={`${p}-provider`}
        name="provider"
        label="Where the review copy is stored"
        hint="Google Drive: share the file as “Anyone with the link”, 1080p or smaller H.264."
        state={state}
      >
        {(props) => (
          <select
            {...props}
            className={selectClassName}
            value={provider}
            onChange={(e) => setProvider(e.target.value as VideoProvider)}
          >
            {VIDEO_PROVIDERS.map((v) => (
              <option key={v} value={v}>
                {PROVIDER_LABEL[v]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        id={`${p}-link`}
        name="videoLink"
        label={provider === "gdrive" ? "Google Drive file link" : "Video file link (https)"}
        hint={
          provider === "gdrive"
            ? "Paste the file's share link (drive.google.com/file/d/…). Folder links do not work."
            : "A link that plays the video file itself, starting with https://."
        }
        state={state}
      >
        {(props) => (
          <Input
            {...props}
            type="url"
            inputMode="url"
            autoComplete="off"
            required
            defaultValue={kept(state, "videoLink")}
          />
        )}
      </Field>
      <Field
        id={`${p}-label`}
        name="versionLabel"
        label="Version label (optional)"
        hint="Shown to the reviewer, e.g. “First cut”."
        state={state}
      >
        {(props) => <Input {...props} maxLength={120} defaultValue={kept(state, "versionLabel")} />}
      </Field>
      <Field
        id={`${p}-instructions`}
        name="instructions"
        label="Instructions for the reviewer (optional)"
        hint="What to look at. The reviewer sees this above the video. Never include pay or editor details."
        state={state}
      >
        {(props) => (
          <Textarea
            {...props}
            rows={3}
            maxLength={2000}
            defaultValue={kept(state, "instructions")}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="grid gap-2">
          <Label htmlFor={`${p}-deadline`}>Review deadline (optional)</Label>
          <Input
            id={`${p}-deadline`}
            name="reviewDeadlineLocal"
            type="datetime-local"
            value={deadlineLocal}
            onChange={(e) => setDeadlineLocal(e.target.value)}
            aria-invalid={state.fieldErrors?.reviewDeadline ? true : undefined}
            aria-describedby={`${p}-deadline-note`}
          />
          <p
            id={`${p}-deadline-note`}
            className={cn(
              "text-sm",
              state.fieldErrors?.reviewDeadline ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {state.fieldErrors?.reviewDeadline?.[0] ?? "No comments after this time."}
          </p>
        </div>
        <Field
          id={`${p}-duration`}
          name="duration"
          label="Length (optional)"
          hint="Minutes:seconds, e.g. 3:25."
          state={state}
        >
          {(props) => (
            <Input
              {...props}
              inputMode="decimal"
              autoComplete="off"
              defaultValue={kept(state, "duration")}
            />
          )}
        </Field>
        <Field
          id={`${p}-fps`}
          name="frameRate"
          label="Frame rate (optional)"
          hint="Shows frame timecodes."
          state={state}
        >
          {(props) => (
            <select
              {...props}
              className={selectClassName}
              defaultValue={kept(state, "frameRate") ?? ""}
            >
              <option value="">Not known</option>
              {FRAME_RATES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label} fps
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Button type="submit" className="justify-self-start" disabled={pending}>
        {pending ? "Starting…" : "Start review"}
      </Button>
    </form>
  );
}

/** Create a review link; the full URL is shown once, with a copy button. */
export function CreateReviewLinkForm({
  projectId,
  sessionId,
}: {
  projectId: string;
  sessionId: string;
}) {
  const [state, action, pending] = useActionState<ReviewLinkFormState, FormData>(
    createReviewLinkAction,
    initialFormState,
  );
  const [copied, setCopied] = useState<string | null>(null);
  const p = `review-link-${sessionId}`;

  return (
    <div className="grid gap-3">
      <form action={action} className="grid gap-3" noValidate>
        <FormMessage state={state} />
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="sessionId" value={sessionId} />
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid gap-2">
            <Label htmlFor={`${p}-days`}>Link expires after (days)</Label>
            <Input
              id={`${p}-days`}
              name="expiresInDays"
              type="number"
              inputMode="numeric"
              min={1}
              max={90}
              className="w-28"
              defaultValue={kept(state, "expiresInDays") ?? "14"}
              aria-invalid={state.fieldErrors?.expiresInDays ? true : undefined}
              aria-describedby={`${p}-days-note`}
            />
          </div>
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? "Creating…" : "Create review link"}
          </Button>
        </div>
        <p
          id={`${p}-days-note`}
          className={cn(
            "text-sm",
            state.fieldErrors?.expiresInDays ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {state.fieldErrors?.expiresInDays?.[0] ??
            "1 to 90 days. You can revoke a link at any time."}
        </p>
      </form>
      {state.status === "success" && state.url ? (
        <div className="grid gap-2 rounded-lg border p-3">
          <Label htmlFor={`${p}-url`}>New review link (shown only once)</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={`${p}-url`}
              readOnly
              value={state.url}
              className="min-w-0 flex-1 font-mono text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(state.url ?? "");
                  setCopied(state.url ?? null);
                } catch {
                  setCopied(null);
                }
              }}
            >
              {copied === state.url ? "Copied" : "Copy link"}
            </Button>
          </div>
          <p className="text-muted-foreground text-sm" role="status">
            Send it to the reviewer now. Anyone with this link can watch the video and comment until
            it expires or you revoke it. It cannot be shown again.
          </p>
        </div>
      ) : null}
    </div>
  );
}
