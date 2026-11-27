import { expect, test, type Page } from "@playwright/test";

import {
  activateEditor,
  confirmAssignmentAwaitingDeposit,
  createAdminWithTotp,
  createConfirmedUser,
  createProjectWithOffer,
  freshTotp,
  lit,
  sql,
  type AdminUser,
  type TestUser,
} from "./support/local-stack";

// UX-1 admin project workspace against the LOCAL stack: every section is its own route, the
// section tabs mark the current one, the next step is a button, nothing scrolls sideways at
// 375px, the dashboard queue opens filtered lists, and non-admins never reach a section.

const SECTIONS = [
  { path: "", tab: "Overview", marker: "Key details" },
  { path: "/brief", tab: "Brief", marker: "Version history" },
  { path: "/editor", tab: "Editor", marker: "Folder shares" },
  { path: "/pay", tab: "Pay and billing", marker: "No terms agreed yet" },
  { path: "/submissions", tab: "Submissions", marker: "No submissions yet" },
  { path: "/review", tab: "Video review", marker: "Nothing to review yet" },
  { path: "/client", tab: "Client updates", marker: "Never the editor, editor pay" },
  { path: "/activity", tab: "Activity", marker: "The latest 30 changes to this project." },
] as const;

async function signIn(page: Page, user: Pick<TestUser, "email" | "password">) {
  await page.goto("/sign-in");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });
}

async function adminSignIn(page: Page, admin: AdminUser) {
  await signIn(page, admin);
  await page.goto("/mfa");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("6-digit code").fill(await freshTotp(admin.totpSecret, admin.enrolledStep));
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("admin project workspace (UX-1)", () => {
  test("admin reaches every section by URL and by tab; next step and dashboard queue are buttons", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const admin = await createAdminWithTotp();
    const editor = await createConfirmedUser("editor-ws");
    activateEditor(editor.id);
    const title = `E2E project workspace ${Date.now()}`;
    const projectId = createProjectWithOffer(admin.id, editor.id, title);
    const base = `/admin/projects/${projectId}`;

    const context = await browser.newContext();
    const page = await context.newPage();
    await adminSignIn(page, admin);

    // Dashboard: a "Needs your attention" queue whose buttons open filtered lists.
    await expect(page.getByRole("heading", { name: "Needs your attention" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByRole("link", { name: "Review submissions" })).toHaveAttribute(
      "href",
      "/admin/projects?filter=in_review",
    );
    await expect(page.getByRole("link", { name: "Verify payments" })).toHaveAttribute(
      "href",
      "/admin/projects?filter=to_verify",
    );
    await expect(page.getByRole("link", { name: "Review inquiries" })).toHaveAttribute(
      "href",
      "/admin/inquiries?filter=new",
    );

    // Projects list: the row is one button-like link with the status and next step in words.
    await page.goto("/admin/projects?filter=open");
    const row = page.getByRole("link", { name: new RegExp(title) });
    await expect(row).toBeVisible({ timeout: 60_000 });
    await expect(row).toContainText("Status: Open");
    await expect(row).toContainText("Next step: View the offer");
    await expect(row).toContainText("Waiting on the editor");
    await row.click();
    await expect(page).toHaveURL(new RegExp(`${base}$`), { timeout: 60_000 });

    // Overview (the old URL): header, Back, breadcrumbs, the next step as a button.
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Project sections" });
    await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("link", { name: "All projects" })).toHaveAttribute(
      "href",
      "/admin/projects",
    );
    await expect(
      page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }),
    ).toBeVisible();
    const next = page.getByRole("link", { name: "View the offer" }).first();
    await expect(next).toHaveAttribute("href", `${base}/editor`);

    // Confirm dialog: keyboard operable, Escape cancels, nothing is archived.
    await page.waitForLoadState("networkidle");
    const archive = page.getByRole("button", { name: "Archive project" });
    await archive.click();
    const dialog = page.getByRole("alertdialog", { name: "Archive this project?" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(archive).toBeFocused();

    // Details open in a side panel and close with Escape.
    // Focus stays inside the panel, a validation message shows inside it with the input kept,
    // and focus returns to the trigger on close.
    const editDetails = page.getByRole("button", { name: "Edit details" });
    await editDetails.click();
    const sheet = page.getByRole("dialog", { name: "Edit details" });
    await expect(sheet).toBeVisible();
    for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
    expect(
      await sheet.evaluate((el) => el.contains(document.activeElement)),
      "focus left the side panel",
    ).toBe(true);
    await sheet.getByLabel("Title", { exact: true }).fill("");
    await sheet.getByRole("button", { name: "Save details" }).click();
    await expect(sheet.getByText("Please fix the highlighted fields.")).toBeVisible({
      timeout: 30_000,
    });
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(editDetails).toBeFocused();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

    // The next step button opens the section that holds the action.
    await next.click();
    await expect(page).toHaveURL(new RegExp(`${base}/editor$`), { timeout: 60_000 });
    await expect(nav.getByRole("link", { name: "Editor" })).toHaveAttribute("aria-current", "page");

    // Every section by direct URL, at 375px: the right tab is current, its content shows, and the
    // page never scrolls sideways (the tab row scrolls inside itself).
    await page.setViewportSize({ width: 375, height: 812 });
    for (const section of SECTIONS) {
      await page.goto(`${base}${section.path}`);
      await expect(nav.getByRole("link", { name: section.tab, exact: true })).toHaveAttribute(
        "aria-current",
        "page",
        { timeout: 60_000 },
      );
      await expect(page.getByText(section.marker).first()).toBeVisible();
      expect(await noSideScroll(page), `${section.tab} scrolls sideways at 375px`).toBe(true);
      // Exactly one current tab.
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    }
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Needs your attention" })).toBeVisible({
      timeout: 60_000,
    });
    expect(await noSideScroll(page)).toBe(true);
    await page.goto("/admin/projects");
    await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible({
      timeout: 60_000,
    });
    expect(await noSideScroll(page)).toBe(true);

    // A malformed id is a not-found page, never a query.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/projects/not-a-uuid/pay");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible({
      timeout: 60_000,
    });
    await context.close();
  });

  test("an active editor reaches no section of the admin project workspace", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const admin = await createAdminWithTotp();
    const editor = await createConfirmedUser("editor-ws-gate");
    activateEditor(editor.id);
    const title = `E2E project workspace gate ${Date.now()}`;
    const projectId = createProjectWithOffer(admin.id, editor.id, title);

    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, editor);
    for (const section of SECTIONS) {
      await page.goto(`/admin/projects/${projectId}${section.path}`);
      await expect(page).toHaveURL(/\/editor$/, { timeout: 60_000 });
      await expect(page.getByRole("navigation", { name: "Project sections" })).toHaveCount(0);
    }
    await context.close();
  });

  test("the payments-to-verify list leaves out cancelled projects", async ({ browser }) => {
    test.setTimeout(240_000);
    const admin = await createAdminWithTotp();
    const editor = await createConfirmedUser("editor-ws-verify");
    activateEditor(editor.id);
    const suffix = Date.now();
    const live = `E2E project verify live ${suffix}`;
    const cancelled = `E2E project verify cancelled ${suffix}`;
    const ids = [live, cancelled].map((title) => {
      const id = createProjectWithOffer(admin.id, editor.id, title);
      confirmAssignmentAwaitingDeposit(admin.id, editor.id, id, 10000);
      return id;
    });
    // Test data only, written directly (triggers off): a recorded, unverified deposit on both,
    // then the second project is cancelled.
    sql(`
      set session_replication_role = replica;
      insert into public.client_milestones
        (project_id, terms_id, seq, kind, share_percent, amount, currency, invoice_issued_at,
         due_date, received_at, transfer_reference, verification_status)
      select p.id, t.id, 1, 'deposit', 50, 5000, 'LKR', now(), current_date - 1, now(),
             'E2E-VERIFY', 'received_unverified'
      from public.projects p join public.project_terms t on t.project_id = p.id and t.status = 'agreed'
      where p.id in (${ids.map(lit).join(", ")});
      update public.projects set status = 'cancelled' where id = ${lit(ids[1]!)};
    `);

    const context = await browser.newContext();
    const page = await context.newPage();
    await adminSignIn(page, admin);
    for (const filter of ["to_verify", "client_overdue"]) {
      await page.goto(`/admin/projects?filter=${filter}`);
      await expect(page.getByRole("link", { name: new RegExp(live) })).toBeVisible({
        timeout: 60_000,
      });
      await expect(page.getByText(cancelled)).toHaveCount(0);
    }
    // The live one's next step is verifying the deposit, on Pay and billing.
    await expect(page.getByRole("link", { name: new RegExp(live) })).toContainText(
      "Next step: Verify the client deposit",
    );
    await context.close();
  });
});
