import { expect, test, type Page } from "@playwright/test";

import {
  activateEditor,
  confirmAssignmentAwaitingDeposit,
  createAdminWithTotp,
  createConfirmedUser,
  createProjectWithOffer,
  type TestUser,
} from "./support/local-stack";

// UX-2 editor project workspace against the LOCAL stack: every section is its own route for the
// editor's OWN project, the tabs mark the current one, the next step is a button to the section
// that holds the action, old ?tab= links redirect, nothing scrolls sideways at 375px, the
// dashboard cards open filtered lists, and nobody else reaches a section.

const SECTIONS = [
  { path: "", tab: "Overview", marker: "Your assignment" },
  { path: "/brief", tab: "Brief", marker: "Before you start" },
  { path: "/submissions", tab: "Submissions", marker: "Submissions open once work has started" },
  {
    path: "/feedback",
    tab: "Feedback & revisions",
    marker: "Change requests open once work has started",
  },
  { path: "/files", tab: "Files", marker: "References" },
  { path: "/pay", tab: "Pay", marker: "Your pay milestones" },
  { path: "/activity", tab: "Activity", marker: "The studio confirmed you" },
] as const;

async function signIn(page: Page, user: Pick<TestUser, "email" | "password">) {
  await page.goto("/sign-in");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("editor project workspace (UX-2)", () => {
  test("an active editor reaches every section of their own project by URL and by tab", async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const admin = await createAdminWithTotp();
    const editor = await createConfirmedUser("editor-ux2");
    activateEditor(editor.id);
    const suffix = Date.now();
    const offeredTitle = `E2E project UX2 offer ${suffix}`;
    const confirmedTitle = `E2E project UX2 confirmed ${suffix}`;
    const offered = createProjectWithOffer(admin.id, editor.id, offeredTitle);
    const confirmed = createProjectWithOffer(admin.id, editor.id, confirmedTitle);
    // Client price 98765: the editor must never see it.
    confirmAssignmentAwaitingDeposit(admin.id, editor.id, confirmed, 98765);
    const base = `/editor/projects/${confirmed}`;

    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, editor);
    await expect(page).toHaveURL(/\/editor$/, { timeout: 60_000 });

    // Dashboard: "What to do next" cards with one button each, my waiting work first.
    await expect(page.getByRole("heading", { level: 1, name: "Editor dashboard" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "What to do next" })).toBeVisible();
    const offersCard = page.getByRole("region", { name: /Offers waiting for your reply/ });
    await expect(offersCard).toContainText("Needs action");
    await expect(offersCard.getByRole("link", { name: "Answer offers" })).toHaveAttribute(
      "href",
      "/editor/projects?filter=to_reply",
    );
    // A queue with nothing waiting stays visible, in words, never colour alone.
    await expect(
      page.getByRole("region", { name: /Work to submit/ }).getByText("Nothing waiting"),
    ).toBeVisible();
    // The invitation row is one whole-row target with a clear button label.
    const invite = page.getByRole("link", { name: new RegExp(offeredTitle) });
    await expect(invite).toContainText("View opportunity");
    await expect(invite).toHaveAttribute("href", `/editor/projects/${offered}`);

    // The card's filtered list holds exactly the offer waiting for my reply.
    await offersCard.getByRole("link", { name: "Answer offers" }).click();
    await expect(page).toHaveURL(/\/editor\/projects\?filter=to_reply$/, { timeout: 60_000 });
    const offerRow = page.getByRole("link", { name: new RegExp(offeredTitle) });
    await expect(offerRow).toBeVisible({ timeout: 60_000 });
    await expect(offerRow).toContainText("Next step: Reply to the offer");
    // (Scoped to the visible list: Next keeps the previous page mounted but hidden.)
    await expect(page.getByRole("list", { name: "Projects" })).toHaveCount(1);
    await expect(
      page
        .getByRole("list", { name: "Projects" })
        .getByRole("link", { name: new RegExp(confirmedTitle) }),
    ).toHaveCount(0);

    // My projects: the confirmed project's row says the studio moves next (the client deposit).
    await page.goto("/editor/projects");
    const row = page.getByRole("link", { name: new RegExp(confirmedTitle) });
    await expect(row).toBeVisible({ timeout: 60_000 });
    await expect(row).toContainText("Status: Confirmed, not started");
    await expect(row).toContainText("Waiting on the studio");
    await expect(row).toContainText("Next step: View the start checklist");
    await expect(row).toContainText("Open project");
    await row.click();
    await expect(page).toHaveURL(new RegExp(`${base}$`), { timeout: 60_000 });

    // Overview: header with Back, breadcrumbs, one h1 and the next step as a button.
    await expect(page.getByRole("heading", { level: 1, name: confirmedTitle })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const nav = page.getByRole("navigation", { name: "Project sections" });
    await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(
      // The Back button: the first "My projects" link inside the page's own header.
      page.getByRole("main").getByRole("link", { name: "My projects", exact: true }).first(),
    ).toHaveAttribute("href", "/editor/projects");
    await expect(
      page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: "My projects" }),
    ).toBeVisible();
    const next = page.getByRole("link", { name: "View the start checklist" });
    await expect(next).toHaveAttribute("href", `${base}/brief`);
    await next.click();
    await expect(page).toHaveURL(new RegExp(`${base}/brief$`), { timeout: 60_000 });
    await expect(nav.getByRole("link", { name: "Brief", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByText("Waiting for the client deposit").first()).toBeVisible();

    // Keyboard: the section tabs are reachable and focus is visible on a real link.
    await nav.getByRole("link", { name: "Files" }).focus();
    await expect(nav.getByRole("link", { name: "Files" })).toBeFocused();

    // Every section by direct URL at 375px: the right tab is current, its content shows, no client
    // price anywhere, and the page never scrolls sideways (the tab row scrolls inside itself).
    await page.setViewportSize({ width: 375, height: 812 });
    for (const section of SECTIONS) {
      await page.goto(`${base}${section.path}`);
      await expect(nav.getByRole("link", { name: section.tab, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
        { timeout: 60_000 },
      );
      await expect(page.getByText(section.marker).first()).toBeVisible();
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByText("98765")).toHaveCount(0);
      expect(await noSideScroll(page), `${section.tab} scrolls sideways at 375px`).toBe(true);
    }
    for (const path of ["/editor", "/editor/projects", "/editor/feedback"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
      expect(await noSideScroll(page), `${path} scrolls sideways at 375px`).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    // Old ?tab= links (Phase 1) land on the matching route.
    for (const tab of ["brief", "submissions", "feedback", "files", "activity"]) {
      await page.goto(`${base}?tab=${tab}`);
      await expect(page).toHaveURL(new RegExp(`${base}/${tab}$`), { timeout: 60_000 });
    }
    await page.goto(`${base}?tab=overview`);
    await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
      { timeout: 60_000 },
    );

    // The offered project: the next step is my reply, on the Overview.
    await page.goto(`/editor/projects/${offered}`);
    await expect(page.getByRole("link", { name: "Reply to the offer" })).toHaveAttribute(
      "href",
      `/editor/projects/${offered}`,
      { timeout: 60_000 },
    );
    await expect(page.getByText("Your move").first()).toBeVisible();

    // A malformed id is a not-found page, never a query.
    await page.goto("/editor/projects/not-a-uuid/pay");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible({
      timeout: 60_000,
    });
    await context.close();
  });

  test("another editor, an applicant and a signed-out visitor reach no section", async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const admin = await createAdminWithTotp();
    const [editorA, editorB, applicant] = await Promise.all([
      createConfirmedUser("editor-ux2-a"),
      createConfirmedUser("editor-ux2-b"),
      createConfirmedUser("applicant-ux2"),
    ]);
    activateEditor(editorA.id);
    activateEditor(editorB.id);
    const title = `E2E project UX2 private ${Date.now()}`;
    const projectA = createProjectWithOffer(admin.id, editorA.id, title);
    const base = `/editor/projects/${projectA}`;

    // Editor B: every section of A's project is a not-found page, never its data.
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    await signIn(pageB, editorB);
    for (const section of SECTIONS) {
      await pageB.goto(`${base}${section.path}`);
      await expect(pageB.getByRole("heading", { name: "Page not found" })).toBeVisible({
        timeout: 60_000,
      });
      await expect(pageB.getByText(title)).toHaveCount(0);
      await expect(pageB.getByRole("navigation", { name: "Project sections" })).toHaveCount(0);
    }
    await contextB.close();

    // An applicant without editor access is sent to their application.
    const contextC = await browser.newContext();
    const pageC = await contextC.newPage();
    await signIn(pageC, applicant);
    for (const section of SECTIONS) {
      await pageC.goto(`${base}${section.path}`);
      await expect(pageC).toHaveURL(/\/apply$/, { timeout: 60_000 });
      await expect(pageC.getByText(title)).toHaveCount(0);
    }
    await contextC.close();

    // Signed out: sign-in, keeping the destination.
    const contextD = await browser.newContext();
    const pageD = await contextD.newPage();
    for (const section of SECTIONS) {
      const path = `${base}${section.path}`;
      await pageD.goto(path);
      await expect(pageD).toHaveURL(/\/sign-in\?next=/, { timeout: 60_000 });
      expect(new URL(pageD.url()).searchParams.get("next")).toBe(path);
    }
    await contextD.close();
  });
});
