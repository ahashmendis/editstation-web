import { expect, test, type Page } from "@playwright/test";

import {
  activateEditor,
  createAdminWithTotp,
  createConfirmedUser,
  createProjectWithOffer,
  createSubmissionDirect,
  freshTotp,
  type AdminUser,
} from "./support/local-stack";

// Phase 2a video review against the LOCAL stack: the admin starts a review of version 1 and
// creates a link; an anonymous browser opens /review/<token>, adds a timecoded comment (the time
// is typed: the test video URL never loads, so nothing depends on Google or a real media file),
// sees it with its marker, the admin sees it on the right version, and revoking blocks the link.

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

test.describe("client video review (Phase 2a)", () => {
  test("admin shares a review link; an anonymous reviewer comments; revoking blocks the link", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const admin = await createAdminWithTotp();
    const editor = await createConfirmedUser("review-editor");
    activateEditor(editor.id);
    const title = `E2E project review ${Date.now()}`;
    const projectId = createProjectWithOffer(admin.id, editor.id, title);
    createSubmissionDirect(projectId);

    // Admin: start a review of version 1 (direct provider) and create a link.
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await adminSignIn(adminPage, admin);
    await adminPage.goto(`/admin/projects/${projectId}/review`);
    const card = adminPage.locator("[data-slot=card]").filter({
      has: adminPage.getByText("Video review", { exact: true }),
    });
    await card.getByText("Start a review").click();
    await card.getByLabel("Where the review copy is stored").selectOption("direct");
    await card
      .getByLabel("Video file link (https)")
      .fill("https://e2e-review-video.invalid/version-1.mp4");
    await card.getByLabel("Version label (optional)").fill("First cut");
    await card.getByLabel("Length (optional)").fill("1:00");
    await card.getByRole("button", { name: "Start review" }).click();
    // The new review replaces the form (the only version now has an open review).
    await expect(card.getByRole("listitem", { name: "Review of version 1" })).toBeVisible({
      timeout: 60_000,
    });

    await card.getByRole("button", { name: "Create review link" }).click();
    const urlField = card.getByLabel("New review link (shown only once)");
    await expect(urlField).toBeVisible({ timeout: 60_000 });
    const reviewUrl = await urlField.inputValue();
    expect(reviewUrl).toMatch(/\/review\/[A-Za-z0-9_-]{43}$/);

    // Anonymous reviewer (no cookies).
    const reviewerContext = await browser.newContext();
    const reviewer = await reviewerContext.newPage();
    await reviewer.goto(reviewUrl);
    await expect(reviewer.getByRole("heading", { level: 1, name: title })).toBeVisible({
      timeout: 60_000,
    });
    await expect(reviewer.getByText("Version 1 · First cut")).toBeVisible();
    // Nothing links into the rest of the site.
    expect(await reviewer.locator("a[href]").count()).toBe(0);

    await reviewer.getByLabel("Moment in the video").fill("0:07");
    await reviewer.getByLabel("Comment", { exact: true }).fill("E2E comment: tighten this cut");
    await reviewer.getByLabel("Your name (optional)").fill("E2E Reviewer");
    await reviewer.getByRole("button", { name: "Add comment at 0:07" }).click();
    await expect(reviewer.getByText("Comment added.")).toBeVisible({ timeout: 60_000 });
    const comments = reviewer.getByRole("list", { name: "Comments in time order" });
    await expect(comments.getByText("E2E comment: tighten this cut")).toBeVisible();
    await expect(comments.getByRole("button", { name: "Go to 00:00:07.000" })).toBeVisible();
    await expect(
      reviewer.getByRole("button", { name: /^Comment 1 at 00:00:07\.000/ }),
    ).toBeVisible();
    // The name is kept for the next comment; the text is cleared.
    await expect(reviewer.getByLabel("Your name (optional)")).toHaveValue("E2E Reviewer");
    await expect(reviewer.getByLabel("Comment", { exact: true })).toHaveValue("");

    // 375px: no horizontal scroll.
    await reviewer.setViewportSize({ width: 375, height: 812 });
    await reviewer.reload();
    await expect(reviewer.getByRole("heading", { level: 1, name: title })).toBeVisible();
    expect(
      await reviewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // Admin sees the original comment on version 1 with its timecode.
    await adminPage.reload();
    const comment = card.getByRole("region", { name: "Comments on version 1" });
    await expect(comment.getByText("E2E comment: tighten this cut")).toBeVisible({
      timeout: 60_000,
    });
    await expect(comment.getByText("00:00:07.000")).toBeVisible();
    await expect(comment.getByText(/E2E Reviewer/)).toBeVisible();

    // Revoke: the link stops working with the generic message.
    await card.getByRole("button", { name: "Revoke link" }).click();
    await card.getByRole("button", { name: "Confirm" }).click();
    // The revoke form goes away with the link's new state.
    await expect(
      card.getByRole("region", { name: "Review links" }).getByText("Revoked", { exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    await reviewer.reload();
    await expect(
      reviewer.getByRole("heading", { name: "This review link is not available" }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(reviewer.getByText("E2E comment: tighten this cut")).toHaveCount(0);

    // A made-up token gets the same page.
    await reviewer.goto(`/review/${"x".repeat(43)}`);
    await expect(
      reviewer.getByRole("heading", { name: "This review link is not available" }),
    ).toBeVisible({ timeout: 60_000 });

    await adminContext.close();
    await reviewerContext.close();
  });
});
