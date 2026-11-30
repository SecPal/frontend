// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError } from "@/services/AuthApiError";
import { listEstablishments } from "@/services/establishmentApi";
import * as employmentApi from "@/services/employmentApi";
import { establishmentFixture } from "@/testUtils/establishmentFixture";
import { EmploymentPanel } from "./EmploymentPanel";

vi.mock("@/services/employmentApi");
vi.mock("@/services/establishmentApi", () => ({ listEstablishments: vi.fn() }));

const existing = {
  id: "past-period",
  employee_id: "emp-1",
  valid_from: "2025-01-01T10:00:00Z",
  valid_until: "2025-12-01T10:00:00Z",
};
const current = {
  id: "current-period",
  employee_id: "emp-1",
  valid_from: "2026-01-01T10:00:00Z",
  valid_until: "2026-05-01T10:00:00Z",
};
const future = {
  id: "future-period",
  employee_id: "emp-1",
  valid_from: "2026-06-01T10:00:00Z",
  valid_until: null,
};
const term = {
  id: "terms-1",
  employment_period_id: current.id,
  effective_from: current.valid_from,
  recorded_at: current.valid_from,
  evidence_id: null,
  contract_type: "part_time" as const,
};
const berlin = establishmentFixture();

function renderPanel(canManage = true) {
  return render(
    <I18nProvider i18n={i18n}>
      <EmploymentPanel employeeId="emp-1" canManage={canManage} />
    </I18nProvider>
  );
}

function timestampForUtcInput(value: string) {
  return new Date(value + "Z").toISOString().replace(".000Z", "Z");
}

function assignmentAt(at: string) {
  return {
    id:
      at === existing.valid_from ? "previous-assignment" : "current-assignment",
    employee_id: "emp-1",
    establishment:
      at === existing.valid_from
        ? { ...berlin, name: "Original establishment" }
        : berlin,
    valid_from: at,
    valid_until: current.valid_until,
  };
}

describe("EmploymentPanel", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-03-01T12:00:00Z"),
    });
    i18n.activate("en");
    vi.mocked(employmentApi.listEmploymentPeriods).mockResolvedValue([
      existing,
      current,
      future,
    ]);
    vi.mocked(employmentApi.getApplicableEmploymentTerms).mockResolvedValue(
      term
    );
    vi.mocked(
      employmentApi.getEffectiveEstablishmentAssignment
    ).mockImplementation(async (_employeeId, at) => assignmentAt(at));
    vi.mocked(listEstablishments).mockResolvedValue([
      berlin,
      establishmentFixture({ id: "est-2", name: "Hamburg" }),
    ]);
    vi.mocked(employmentApi.listPersonnelEvidence).mockResolvedValue([
      {
        id: "evidence-1",
        title: "Signed agreement",
        file_name: "agreement.pdf",
        classification: "agreement",
      },
    ]);
  });

  afterEach(() => vi.useRealTimers());

  it("uses the effective instant for history and distinguishes current, future and past periods", async () => {
    const user = userEvent.setup();
    renderPanel(false);

    expect(await screen.findByText("Current period")).toBeVisible();
    expect(screen.getByText("Future period")).toBeVisible();
    const past = screen.getByText("Past period").closest("li");
    expect(past).not.toBeNull();
    await user.click(
      within(past!).getByRole("button", { name: "Inspect period" })
    );
    expect(await screen.findByText("Original establishment")).toBeVisible();
    expect(employmentApi.getApplicableEmploymentTerms).toHaveBeenLastCalledWith(
      "emp-1",
      existing.id,
      existing.valid_from,
      expect.any(AbortSignal)
    );
    expect(
      screen.queryByRole("button", { name: "Add employment period" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Schedule establishment transfer" })
    ).toBeNull();
  });

  it("distinguishes protected history from a successful empty result", async () => {
    vi.mocked(employmentApi.listEmploymentPeriods).mockRejectedValueOnce(
      new AuthApiError("private details", undefined, 403)
    );
    const first = renderPanel(false);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Employment periods are unavailable."
    );
    expect(screen.queryByText("private details")).toBeNull();
    expect(screen.queryByText("No employment periods are visible.")).toBeNull();
    first.unmount();

    vi.mocked(employmentApi.listEmploymentPeriods).mockResolvedValueOnce([]);
    renderPanel(false);
    expect(
      await screen.findByText("No employment periods are visible.")
    ).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("adds a fixed-term period to the same personnel record using authorized evidence", async () => {
    const user = userEvent.setup();
    const date = "2026-12-01T10:00";
    const end = "2027-12-01T10:00";
    vi.mocked(employmentApi.createEmploymentPeriod).mockResolvedValue({
      ...future,
      valid_from: timestampForUtcInput(date),
      valid_until: timestampForUtcInput(end),
    });
    renderPanel();
    await user.click(
      screen.getByRole("button", { name: "Add employment period" })
    );
    await screen.findByRole("option", { name: "Signed agreement" });
    fireEvent.change(screen.getByLabelText(/^effective from \(utc\)$/i), {
      target: { value: date },
    });
    fireEvent.change(screen.getByLabelText("Agreed expiry (UTC)"), {
      target: { value: end },
    });
    await user.selectOptions(screen.getByLabelText("Establishment"), berlin.id);
    await user.selectOptions(
      screen.getByLabelText("Agreement evidence"),
      "evidence-1"
    );
    await user.selectOptions(
      screen.getByLabelText("Contract Type"),
      "full_time"
    );
    await user.click(
      screen.getByRole("button", { name: "Save employment change" })
    );

    expect(
      employmentApi.createEmploymentPeriod
    ).toHaveBeenCalledExactlyOnceWith(
      "emp-1",
      {
        establishment_id: berlin.id,
        valid_from: timestampForUtcInput(date),
        valid_until: timestampForUtcInput(end),
        initial_terms: {
          evidence_id: "evidence-1",
          contract_type: "full_time",
          position: null,
        },
      },
      expect.any(AbortSignal)
    );
    await waitFor(() =>
      expect(employmentApi.listEmploymentPeriods).toHaveBeenCalledTimes(2)
    );
  });

  it("passes the authoritative prior assignment when scheduling a transfer and reports a conflict", async () => {
    const user = userEvent.setup();
    const date = "2026-04-01T10:00";
    vi.mocked(employmentApi.createEstablishmentAssignment).mockRejectedValue(
      new AuthApiError("hidden assignment", undefined, 409)
    );
    renderPanel();

    await user.click(
      await screen.findByRole("button", {
        name: "Schedule establishment transfer",
      })
    );
    await screen.findByRole("option", { name: "Hamburg" });
    fireEvent.change(screen.getByLabelText(/^effective from \(utc\)$/i), {
      target: { value: date },
    });
    await user.selectOptions(screen.getByLabelText("Establishment"), "est-2");
    await user.click(
      screen.getByRole("button", { name: "Save employment change" })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /conflicts with existing employment history/i
    );
    expect(screen.queryByText("hidden assignment")).toBeNull();
    expect(
      employmentApi.createEstablishmentAssignment
    ).toHaveBeenCalledExactlyOnceWith(
      "emp-1",
      {
        establishment_id: "est-2",
        replaces_assignment_id: "current-assignment",
        valid_from: timestampForUtcInput(date),
        valid_until: current.valid_until,
      },
      expect.any(AbortSignal)
    );
  });
});
