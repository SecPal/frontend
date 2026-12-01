// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages as deMessages } from "@/locales/de/messages.mjs";
import { messages as enMessages } from "@/locales/en/messages.mjs";
import { ApiError } from "@/services/ApiError";
import { createEmployee } from "@/services/employeeApi";
import { employeeFixture } from "@/testUtils/employeeFixture";
import { EmployeeCreate } from "./EmployeeCreate";

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("@/services/employeeApi", () => ({ createEmployee: vi.fn() }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => navigate,
}));

function renderPage() {
  render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter>
        <EmployeeCreate />
      </MemoryRouter>
    </I18nProvider>
  );
}

function enterIdentity() {
  fireEvent.change(screen.getByLabelText(/first name/i), {
    target: { value: "John" },
  });
  fireEvent.change(screen.getByLabelText(/last name/i), {
    target: { value: "Doe" },
  });
  fireEvent.change(screen.getByLabelText(/^email/i), {
    target: { value: "john.doe@secpal.dev" },
  });
  fireEvent.change(screen.getByLabelText(/date of birth/i), {
    target: { value: "01/02/1990" },
  });
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: /^create employee$/i }));
}

describe("EmployeeCreate", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    i18n.load("en", enMessages);
    i18n.load("de", deMessages);
    i18n.activate("en");
    vi.mocked(createEmployee).mockResolvedValue(employeeFixture());
  });

  it("creates a personnel record with the shared address form and supported request fields", async () => {
    renderPage();
    enterIdentity();
    const street = screen.getByLabelText(/^street$/i);
    fireEvent.change(street, { target: { value: "Example Street" } });
    submit();

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith("/employees/emp-1")
    );
    expect(createEmployee).toHaveBeenCalledExactlyOnceWith({
      first_name: "John",
      last_name: "Doe",
      email: "john.doe@secpal.dev",
      date_of_birth: "1990-01-02",
      phone: "",
      status: "pre_contract",
      addresses: [expect.objectContaining({ street: "Example Street" })],
    });
    expect(
      screen.queryByLabelText(
        /legal entity|management level|contract start date|send onboarding invitation/i
      )
    ).toBeNull();
  });

  it("shows a submit summary and focuses the first empty required field", async () => {
    renderPage();
    submit();

    expect(
      await screen.findByText(
        "Please correct the highlighted fields before submitting."
      )
    ).toBeVisible();
    expect(screen.getByLabelText(/first name/i)).toHaveFocus();
    expect(screen.getByLabelText(/first name/i)).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(createEmployee).not.toHaveBeenCalled();
  });

  it("rejects an invalid birth date before submitting", async () => {
    renderPage();
    enterIdentity();
    fireEvent.change(screen.getByLabelText(/date of birth/i), {
      target: { value: "02/31/1990" },
    });
    submit();

    expect(await screen.findByText(/invalid date/i)).toBeVisible();
    expect(createEmployee).not.toHaveBeenCalled();
  });

  it("normalizes the birth date in the selected locale", () => {
    i18n.activate("de");
    renderPage();
    const input = screen.getByLabelText(/geburtsdatum/i);
    fireEvent.change(input, { target: { value: "1.2.1990" } });
    fireEvent.blur(input);
    expect(input).toHaveValue("01.02.1990");
  });

  it("connects an API validation failure to the editable field", async () => {
    vi.mocked(createEmployee).mockRejectedValueOnce(
      new ApiError("Validation failed", 422, { email: ["Check the address."] })
    );
    renderPage();
    enterIdentity();
    submit();

    expect(await screen.findByText("Check the address.")).toBeVisible();
    expect(screen.getByLabelText(/^email/i)).toHaveFocus();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("returns to the employee list when cancelled", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(navigate).toHaveBeenCalledWith("/employees");
  });
});
