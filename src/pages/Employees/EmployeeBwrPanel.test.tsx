// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { employeeFixture } from "@/testUtils/employeeFixture";
import { EmployeeBwrPanel } from "./EmployeeBwrPanel";

it("renders the recorded BWR status and dates without legacy mutation controls", () => {
  i18n.activate("en");
  render(
    <I18nProvider i18n={i18n}>
      <EmployeeBwrPanel
        employee={employeeFixture({
          bwr_id: "1234567",
          bwr_status: "pending",
          bwr_submission_date: "2026-03-01",
        })}
      />
    </I18nProvider>
  );

  expect(screen.getByText("Pending")).toBeVisible();
  expect(screen.getByText("1234567")).toBeVisible();
  expect(screen.getByText("BWR Submission Date")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});
