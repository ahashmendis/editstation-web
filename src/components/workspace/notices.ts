// Result messages that must survive a redirect after a server action (ActionBanner). The URL
// carries only a short key (?notice=project-created); the text always comes from this list, so a
// crafted link can never put its own words on the page.

export const NOTICE_PARAM = "notice";

export const NOTICES = {
  "project-created": {
    tone: "success",
    message: "Project created. Finish the brief, then open the project so editors can be invited.",
  },
  "inquiry-converted": {
    tone: "success",
    message:
      "Inquiry converted into a draft project. Check the details and brief before opening it.",
  },
} as const satisfies Record<string, { tone: "success" | "info"; message: string }>;

export type NoticeKey = keyof typeof NOTICES;

/** The notice for a search param value, or null for anything not on the list. */
export function parseNotice(value: string | string[] | null | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !Object.hasOwn(NOTICES, raw)) return null;
  const key = raw as NoticeKey;
  return { key, ...NOTICES[key] };
}

/** A path with a notice added, for a redirect. */
export function withNotice(path: string, key: NoticeKey) {
  return `${path}${path.includes("?") ? "&" : "?"}${NOTICE_PARAM}=${key}`;
}
