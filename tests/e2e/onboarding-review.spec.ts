// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./auth.setup";
import {
  buildOfflineLiveMockUser,
  installMockAuthRoutes,
  installStoredMockBrowserSession,
  selectedMembershipFixture,
} from "./offline-live-helpers";

const onboardingReviewMockUser = buildOfflineLiveMockUser({
  permissions: [],
});

const employeeId = "0193c0c4-9c00-7000-8000-000000000033";

function buildEmployeeDetailResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: employeeId,
    employee_number: "E404",
    first_name: "Jordan",
    last_name: "Reviewer",
    full_name: "Jordan Reviewer",
    email: "jordan.reviewer@secpal.dev",
    phone: "+49 151 00000042",
    date_of_birth: "1990-01-01",
    bwr_id: null,
    bwr_status: "not_registered",
    bwr_registered_at: null,
    status: "pre_contract",
    onboarding_completed: true,
    onboarding_workflow: {
      status: "submitted_for_review",
    },
    created_at: "2026-05-01T00:00:00Z",
    updated_at: "2026-05-01T00:00:00Z",
    ...overrides,
  };
}

async function installOnboardingReviewMockSession(page: Page) {
  await installMockAuthRoutes(
    page.context(),
    onboardingReviewMockUser,
    selectedMembershipFixture,
    {
      collections: { employees: "tenant" },
      resources: { ["employee/" + employeeId]: ["onboarding.confirm"] },
    }
  );
  await installStoredMockBrowserSession(page, onboardingReviewMockUser);
}

async function installOnboardingReviewRoutes(
  context: BrowserContext,
  requestLog: string[]
) {
  let employee = buildEmployeeDetailResponse();

  await context.route("**/v1/employees/" + employeeId, async (route) => {
    const url = new URL(route.request().url());
    requestLog.push(`${route.request().method()} ${url.pathname}${url.search}`);

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: employee }),
    });
  });

  await context.route(
    "**/v1/onboarding-review/employees/" + employeeId + "/confirm",
    async (route) => {
      const url = new URL(route.request().url());
      requestLog.push(
        `${route.request().method()} ${url.pathname}${url.search}`
      );

      employee = buildEmployeeDetailResponse({
        onboarding_workflow: {
          status: "ready_for_activation",
        },
      });

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: employee }),
      });
    }
  );
}

test.describe("Neutral onboarding review flows", () => {
  test("uses the neutral onboarding review confirm endpoint from employee detail", async ({
    authenticatedPage: page,
  }) => {
    const requestLog: string[] = [];

    await installOnboardingReviewMockSession(page);
    await installOnboardingReviewRoutes(page.context(), requestLog);

    await page.goto("/employees/" + employeeId);
    await page.waitForLoadState("networkidle");

    await expect(
      page.getByRole("button", { name: /Confirm Onboarding/i })
    ).toBeVisible();
    expect(requestLog).toContain("GET /v1/employees/" + employeeId);

    page.once("dialog", async (dialog) => {
      expect(dialog.type()).toBe("confirm");
      await dialog.accept();
    });

    await page.getByRole("button", { name: /Confirm Onboarding/i }).click();

    await expect(
      page.getByRole("button", { name: /Confirm Onboarding/i })
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Activate$/i })).toHaveCount(
      0
    );
    expect(requestLog).toContain(
      "POST /v1/onboarding-review/employees/" + employeeId + "/confirm"
    );
  });
});
