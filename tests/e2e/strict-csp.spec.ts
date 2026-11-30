// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import {
  buildOfflineLiveMockUser,
  installMockAuthRoutes,
  installMockEstablishmentRoutes,
  offlineLiveMockEstablishment,
  loginWithMockedBrowserSession,
} from "./offline-live-helpers";
import { installStrictCspAudit } from "./strict-csp-audit";

test("runs the production PWA without CSP violations", async ({ page }) => {
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  const resourceFailures: string[] = [];
  const authenticatedUser = buildOfflineLiveMockUser();

  await installMockAuthRoutes(
    page.context(),
    authenticatedUser,
    {
      preference: "ask",
      memberships: [
        {
          membership_id: "0193c0c4-9c00-7000-8000-000000000001",
          tenant_name: "Workspace One",
          employee_id: "0193c0c4-9c00-7000-8000-000000000033",
          status: "active",
          selected: false,
        },
        {
          membership_id: "0193c0c4-9c00-7000-8000-000000000002",
          tenant_name: "Workspace Two",
          status: "active",
          selected: false,
        },
      ],
    },
    {
      collections: { establishments: "scoped", employees: "tenant" },
      targetlessActions: ["employees.create"],
    }
  );
  await installMockEstablishmentRoutes(page.context());
  const onboardingTemplate = {
    id: "csp-template",
    name: "CSP browser contract",
    title: "CSP browser contract",
    description: "Exercises the production onboarding progress component.",
    form_schema: {
      type: "object",
      properties: {
        preferred_name: {
          type: "string",
          title: "Preferred name",
        },
      },
    },
    is_required: true,
    is_system_template: true,
    sort_order: 1,
    can_be_deleted: false,
    can_be_edited: false,
  };
  await page
    .context()
    .route("**/v1/onboarding/templates/csp-template", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: onboardingTemplate }),
      })
    );
  await page.context().route("**/v1/onboarding/templates", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [onboardingTemplate] }),
    })
  );
  await page.context().route("**/v1/onboarding/submissions", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [] }),
    })
  );
  await page.context().route("**/v1/onboarding/nationalities", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [] }),
    })
  );
  await page.context().route("**/v1/onboarding/steps", (route) =>
    route.fulfill({
      json: {
        data: {
          employee_id: "0193c0c4-9c00-7000-8000-000000000033",
          status: "pre_contract",
          employment_start: { status: "available", date: "2027-01-05" },
        },
      },
      headers: { "cache-control": "no-store" },
    })
  );
  const strictCspAudit = await installStrictCspAudit(page);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    if (
      ![
        "document",
        "script",
        "stylesheet",
        "font",
        "image",
        "serviceworker",
      ].includes(request.resourceType())
    ) {
      return;
    }

    const failure = request.failure();
    resourceFailures.push(
      `${request.resourceType()} ${request.url()}: ${failure?.errorText ?? "failed"}`
    );
  });

  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: /welcome to secpal/i })
  ).toBeVisible();
  await expect(page.locator("link[rel=stylesheet]")).toHaveCount(1);

  const languageSelect = page.getByRole("combobox", {
    name: /select language|sprache auswählen/i,
  });
  await languageSelect.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.getByRole("option", { name: "Deutsch" }).click();
  await expect(languageSelect).toContainText("Deutsch");
  await languageSelect.click();
  await page.getByRole("option", { name: "English" }).click();
  await expect(languageSelect).toContainText("English");

  await page.getByRole("button", { name: /legal/i }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: /source code/i })
  ).toBeFocused();
  await page.keyboard.press("Escape");

  await expect(page.getByRole("form", { name: /login form/i })).toBeVisible();

  await loginWithMockedBrowserSession(page);
  await expect(
    page.getByRole("combobox", { name: /choose a workspace/i })
  ).toBeVisible();

  await page
    .getByRole("combobox", { name: /choose a workspace/i })
    .selectOption({ label: "Workspace One" });
  await page.getByRole("button", { name: /open workspace/i }).click();
  await expect(
    page.getByRole("heading", { name: /welcome to secpal/i })
  ).toBeVisible();

  const sidebar = page.locator('[data-slot="sidebar"]').first();
  const sidebarTrigger = page
    .getByRole("button", { name: /toggle sidebar/i })
    .first();
  if ((await sidebar.getAttribute("data-state")) === "expanded") {
    await sidebarTrigger.click();
  }
  await expect(sidebar).toHaveAttribute("data-state", "collapsed");
  await sidebar.getByRole("link", { name: /^home$/i }).hover();
  await expect(page.getByRole("tooltip", { name: /^home$/i })).toBeVisible();
  await sidebarTrigger.click();
  await expect(sidebar).toHaveAttribute("data-state", "expanded");

  await page.evaluate(() => {
    window.history.pushState({}, "", "/organization");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(
    page.getByRole("heading", { name: /^establishments$/i })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: offlineLiveMockEstablishment.name })
  ).toBeVisible();
  await page.evaluate(() => {
    window.history.pushState({}, "", "/employees/create");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(
    page.getByRole("heading", { name: /create new employee/i })
  ).toBeVisible();
  const firstName = page.getByRole("textbox", { name: /first name/i });
  await firstName.fill("CSP Test");
  await expect(firstName).toHaveValue("CSP Test");

  await page.evaluate(() => {
    window.history.pushState({}, "", "/onboarding");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(
    page.getByRole("progressbar", { name: /onboarding progress/i })
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.history.pushState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(
    page.getByRole("heading", { name: /welcome to secpal/i })
  ).toBeVisible();
  await page
    .getByRole("button", { name: /toggle sidebar/i })
    .first()
    .click();
  const mobileNavigation = page.getByRole("dialog", { name: /navigation/i });
  await expect(mobileNavigation).toBeVisible();
  await mobileNavigation
    .getByRole("button", { name: /close navigation/i })
    .click();
  await expect(mobileNavigation).not.toBeVisible();

  await expect
    .poll(() =>
      page.evaluate(async () =>
        Boolean(await navigator.serviceWorker.getRegistration())
      )
    )
    .toBe(true);

  await expect(page.locator("style")).toHaveCount(0);
  await expect(page.locator("script[src]")).toHaveCount(4);
  await expect(page.locator("script:not([src])")).toHaveCount(0);
  expect(await page.locator("[onclick],[onload],[onerror]").count()).toBe(0);
  expect(strictCspAudit.executableElementMutations).toEqual([]);
  expect(strictCspAudit.violations).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(resourceFailures).toEqual([]);
});
