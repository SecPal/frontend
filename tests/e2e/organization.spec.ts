// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import { loginViaUI } from "./auth.setup";
import {
  installMockAuthRoutes,
  installMockEstablishmentRoutes,
  offlineLiveMockEstablishment,
  offlineLiveMockUser,
  selectedMembershipFixture,
} from "./offline-live-helpers";

test.use({ serviceWorkers: "block" });

test("lists the flat establishment catalog under the selected membership", async ({
  context,
  page,
}) => {
  await installMockAuthRoutes(
    context,
    offlineLiveMockUser,
    selectedMembershipFixture,
    {
      collections: { establishments: "scoped" },
    }
  );
  await installMockEstablishmentRoutes(context);
  const oldRequests: string[] = [];
  context.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/v1/organizational-units")) oldRequests.push(path);
  });
  await loginViaUI(page, offlineLiveMockUser.email, "password");

  await page.goto("/organization");
  await expect(
    page.getByRole("heading", { name: "Establishments" })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: offlineLiveMockEstablishment.name })
  ).toBeVisible();

  await page.goto("/organizational-units");
  await expect(page.getByText("Page Not Found", { exact: true })).toBeVisible();
  expect(oldRequests).toEqual([]);
});

test("does not fetch an establishment catalog without its independent grant", async ({
  context,
  page,
}) => {
  await installMockAuthRoutes(
    context,
    offlineLiveMockUser,
    selectedMembershipFixture,
    {
      collections: { customers: "tenant" },
    }
  );
  const catalogRequests: string[] = [];
  context.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/v1/establishments") catalogRequests.push(path);
  });
  await loginViaUI(page, offlineLiveMockUser.email, "password");
  await page.goto("/organization");

  await expect(page.getByText("Page Not Found", { exact: true })).toBeVisible();
  expect(catalogRequests).toEqual([]);
});
