import { expect, test, type Page } from "@playwright/test";

import {
  activateEditor,
  confirmAssignmentAwaitingDeposit,
  createAdminWithTotp,
  createConfirmedUser,
  createProjectWithOffer,
  createReviewLinkDirect,
  freshTotp,
  startWorkAndSubmit,
  type AdminUser,
  type TestUser,
} from "./support/local-stack";

// Phase 3a moderation and relay against the LOCAL stack. The project reaches "version 1 waiting
// for review" through the real functions; the review session and link are created through the real
// admin functions (direct provider: the video never loads, the time is typed, as in review.spec).
// A reviewer comments twice; the admin approves one with an edited instruction and rejects the
// other, then requests changes on version 1 sending the approved one. Editor A sees the timecode
// and the edited instruction, never the reviewer's words or the rejected comment; editor B cannot
// open the project. New pages have no horizontal scroll at 375px.

async function adminSignIn(page: Page, admin: AdminUser) {
  await page.goto("/sign-in");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(admin.email);
  await page.getByLabel("Password").fill(admin.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mfa/, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await page.getByLabel("6-digit code").fill(await freshTotp(admin.totpSecret, admin.enrolledStep));
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
}

async function signIn(page: Page, user: Pick<TestUser, "email" | "password">) {
  await page.goto("/sign-in");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 60_000 });
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const ORIGINAL = "E2E original words: the logo flashes too early";
const REJECTED = "E2E rejected words: change the whole concept";
const INSTRUCTION = "E2E instruction: trim two frames before the logo";
const REVIEWER_NAME = "E2E Reviewer Nimal";

test.describe("review moderation and relay (Phase 3a)", () => {
  test("approved, edited comments reach only the assigned editor; rejected ones never do", async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const admin = await createAdminWithTotp();
    const editorA = await createConfirmedUser("moderation-editor-a");
    const editorB = await createConfirmedUser("moderation-editor-b");
    activateEditor(editorA.id);
    activateEditor(editorB.id);
    const title = `E2E project moderation ${Date.now()}`;
    const projectId = createProjectWithOffer(admin.id, editorA.id, title);
    confirmAssignmentAwaitingDeposit(admin.id, editorA.id, projectId, 20000);
    const submissionId = startWorkAndSubmit(admin.id, editorA.id, projectId);
    expect(submissionId).toMatch(/^[0-9a-f-]{36}$/);
    const token = createReviewLinkDirect(admin.id, submissionId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // Reviewer (no account): two timecoded comments.
    const reviewerContext = await browser.newContext();
    const reviewer = await reviewerContext.newPage();
    await reviewer.goto(`/review/${token}`);
    await expect(reviewer.getByRole("heading", { level: 1, name: title })).toBeVisible({
      timeout: 60_000,
    });
    for (const [time, body] of [
      ["0:07", ORIGINAL],
      ["0:12", REJECTED],
    ] as const) {
      await reviewer.getByLabel("Moment in the video").fill(time);
      await reviewer.getByLabel("Comment", { exact: true }).fill(body);
      await reviewer.getByLabel("Your name (optional)").fill(REVIEWER_NAME);
      await reviewer.getByRole("button", { name: `Add comment at ${time}` }).click();
      await expect(
        reviewer.getByRole("list", { name: "Comments in time order" }).getByText(body),
      ).toBeVisible({ timeout: 60_000 });
    }
    await reviewerContext.close();

    // Admin: the dashboard card opens the queue; the queue row opens the project's Video review.
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await adminSignIn(adminPage, admin);
    await adminPage.getByRole("link", { name: "Moderate comments" }).click();
    await expect(adminPage).toHaveURL(/\/admin\/reviews$/, { timeout: 60_000 });
    await expect(
      adminPage.getByRole("heading", { level: 1, name: "Review comments" }),
    ).toBeVisible();
    const row = adminPage
      .getByRole("link")
      .filter({ hasText: title })
      .filter({ hasText: ORIGINAL });
    await expect(row).toBeVisible({ timeout: 60_000 });

    // 375px: the queue has no horizontal scroll.
    await adminPage.setViewportSize({ width: 375, height: 812 });
    await adminPage.reload();
    await expect(row).toBeVisible({ timeout: 60_000 });
    expect(await noSideScroll(adminPage)).toBe(true);
    await adminPage.setViewportSize({ width: 1280, height: 900 });

    await row.click();
    await expect(adminPage).toHaveURL(new RegExp(`/admin/projects/${projectId}/review$`), {
      timeout: 60_000,
    });

    // Let the page hydrate (and `next dev` compile it) before opening the sheet.
    await adminPage.waitForLoadState("networkidle");
    // Approve the first comment with an edited instruction.
    await adminPage.getByRole("button", { name: "Moderate the comment at 00:00:07.000" }).click();
    const sheet = adminPage.getByRole("dialog", { name: "Moderate comment" });
    await expect(
      sheet.getByRole("region", { name: "Original comment" }).getByText(ORIGINAL),
    ).toBeVisible({ timeout: 30_000 });
    await sheet.getByLabel("Instruction for the editor").fill(INSTRUCTION);
    await sheet.getByRole("button", { name: "Approve for editor" }).click();
    await expect(adminPage.getByText(/Comment approved for the editor/)).toBeVisible({
      timeout: 60_000,
    });
    await expect(sheet).toHaveCount(0);
    const comments = adminPage.getByRole("region", { name: "Comments on version 1" });
    await expect(comments.getByText(INSTRUCTION)).toBeVisible({ timeout: 60_000 });

    // Reject the second with an internal reason.
    await adminPage.getByRole("button", { name: "Moderate the comment at 00:00:12.000" }).click();
    const sheet2 = adminPage.getByRole("dialog", { name: "Moderate comment" });
    await sheet2.getByLabel("Reason for rejecting (internal)").fill("E2E out of scope");
    await sheet2.getByRole("button", { name: "Reject" }).click();
    await expect(adminPage.getByText(/Comment rejected/)).toBeVisible({ timeout: 60_000 });
    await expect(comments.getByText("Rejected", { exact: true })).toBeVisible({ timeout: 60_000 });

    // Request changes on version 1 and send the approved comment with the round.
    await adminPage.goto(`/admin/projects/${projectId}/submissions`);
    const choice = adminPage.getByRole("checkbox", { name: new RegExp(INSTRUCTION) });
    await expect(choice).toBeVisible({ timeout: 60_000 });
    // Only the approved comment is offered; the rejected one is not.
    await expect(adminPage.getByText(REJECTED)).toHaveCount(0);
    await adminPage.getByLabel("Feedback for the editor").fill("E2E see the timecoded notes");
    await adminPage.getByLabel("Classify the change").selectOption("client_revision");
    await adminPage.getByLabel("Reason for this classification").fill("E2E client asked");
    await choice.check();
    await adminPage.getByRole("button", { name: "Save review" }).click();
    // The review form gives way to the new open change request (existing behaviour)...
    await expect(adminPage.getByRole("heading", { name: "Open change requests" })).toBeVisible({
      timeout: 60_000,
    });
    // ...and the comment is now marked as sent on the Video review page.
    await adminPage.goto(`/admin/projects/${projectId}/review`);
    await expect(comments.getByText("Sent to editor", { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    await adminContext.close();

    // Editor A: timecode and the edited instruction, never the reviewer's words or the rejected one.
    const editorContext = await browser.newContext();
    const editorPage = await editorContext.newPage();
    await signIn(editorPage, editorA);
    await editorPage.goto(`/editor/projects/${projectId}/feedback`);
    const notes = editorPage.locator("[data-slot=card]").filter({
      has: editorPage.getByText("Timecoded notes", { exact: true }),
    });
    await expect(notes.getByText(INSTRUCTION)).toBeVisible({ timeout: 60_000 });
    await expect(notes.getByText("00:00:07.000")).toBeVisible();
    await expect(notes.getByRole("link", { name: /Open your version 1/ })).toHaveAttribute(
      "href",
      "https://drive.example/e2e-moderation-v1",
    );
    await expect(editorPage.getByText(ORIGINAL)).toHaveCount(0);
    await expect(editorPage.getByText(REJECTED)).toHaveCount(0);
    await expect(editorPage.getByText("E2E out of scope")).toHaveCount(0);
    await expect(editorPage.getByText(REVIEWER_NAME)).toHaveCount(0);
    expect(await editorPage.content()).not.toContain(REVIEWER_NAME);
    expect(await editorPage.content()).not.toContain(ORIGINAL);
    expect(await editorPage.content()).not.toContain(REJECTED);

    await editorPage.setViewportSize({ width: 375, height: 812 });
    await editorPage.reload();
    await expect(notes.getByText(INSTRUCTION)).toBeVisible({ timeout: 60_000 });
    expect(await noSideScroll(editorPage)).toBe(true);
    await editorContext.close();

    // Editor B cannot open the project at all.
    const bContext = await browser.newContext();
    const bPage = await bContext.newPage();
    await signIn(bPage, editorB);
    await bPage.goto(`/editor/projects/${projectId}/feedback`);
    await expect(bPage.getByRole("heading", { name: "Page not found" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(bPage.getByText(INSTRUCTION)).toHaveCount(0);
    await bContext.close();
  });
});
