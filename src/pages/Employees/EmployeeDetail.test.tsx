// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { employeeFixture } from "@/testUtils/employeeFixture";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { messages as deMessages } from "../../locales/de/messages.mjs";
import { messages as enMessages } from "../../locales/en/messages.mjs";
import type { Employee } from "@/types/api";
import { EmployeeDetail } from "./EmployeeDetail";
import * as employeeApi from "../../services/employeeApi";
import * as qualificationApi from "../../services/qualificationApi";

const { mockUseUserCapabilities } = vi.hoisted(() => ({
  mockUseUserCapabilities: vi.fn(),
}));

// Mock the API modules
vi.mock("../../services/employeeApi");
vi.mock("../../services/qualificationApi");
vi.mock("../../services/addressApi", () => ({
  fetchAddressStreetSuggestions: vi.fn().mockResolvedValue({
    data: [],
    meta: { source: "OpenPLZ API Data", imported_at: "2026-10-18T00:00:00Z" },
  }),
  fetchAddressLocalitySuggestions: vi.fn().mockResolvedValue({
    data: [],
    meta: { source: "OpenPLZ API Data", imported_at: "2026-10-18T00:00:00Z" },
  }),
}));
vi.mock("../../hooks/useUserCapabilities", () => ({
  useUserCapabilities: mockUseUserCapabilities,
}));

// Helper to render with all required providers and route parameter
const renderWithProviders = (employeeId: string, hash = "") => {
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={[`/employees/${employeeId}${hash}`]}>
        <Routes>
          <Route path="/employees/:id" element={<EmployeeDetail />} />
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
};

function renderWithRouteChange() {
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={["/employees/emp-1"]}>
        <Link to="/employees/emp-2">Next employee</Link>
        <Link to="/employees/emp-1">First employee</Link>
        <Routes>
          <Route path="/employees/:id" element={<EmployeeDetail />} />
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

const mockEmployee: Employee = employeeFixture({
  id: "emp-1",
  employee_number: "E001",
  first_name: "John",
  last_name: "Doe",
  full_name: "John Doe",
  email: "john.doe@secpal.dev",
  phone: "+1234567890",
  date_of_birth: "1990-01-01",
  bwr_id: null,
  bwr_status: "not_registered",
  bwr_registered_at: null,
  bwr_submission_date: null,
  status: "active",
  onboarding_completed: false,
  onboarding_workflow: {
    status: "invited",
  },
  addresses: [
    {
      id: "addr-default",
      street: null,
      house_number: null,
      postal_code: null,
      city: null,
      supplement: null,
      country: null,
      resided_from: null,
      resided_until: null,
    },
  ],
  structured_address: null,
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-01T00:00:00Z",
});

describe("EmployeeDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    i18n.load("en", enMessages);
    i18n.load("de", deMessages);
    i18n.activate("en");
    mockUseUserCapabilities.mockReturnValue({
      actions: {
        employees: {
          create: true,
          update: true,
          delete: true,
          confirmOnboarding: true,
        },
      },
    });

    // Setup default mocks
    vi.mocked(employeeApi.fetchEmployee)
      .mockReset()
      .mockResolvedValue(mockEmployee);
    vi.mocked(employeeApi.updateEmployee).mockResolvedValue(mockEmployee);
    vi.mocked(qualificationApi.fetchEmployeeQualifications).mockResolvedValue(
      []
    );
  });

  it("opens authorized employment history separately from the personnel record", async () => {
    const fetchEmployment = vi.fn().mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetchEmployment);
    try {
      renderWithProviders("emp-1", "#employment");
      expect(
        await screen.findByText("No employment periods are visible.")
      ).toBeVisible();
      expect(fetchEmployment).toHaveBeenCalledWith(
        expect.stringMatching(/\/v1\/employees\/emp-1\/employment-periods$/u),
        expect.objectContaining({ credentials: "include", cache: "no-store" })
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("should render employee details", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    expect(screen.getAllByText("E001").length).toBeGreaterThan(0);
    expect(screen.queryByText("legal-entity-1")).not.toBeInTheDocument();
    expect(screen.queryByText("establishment-1")).not.toBeInTheDocument();
    expect(screen.queryByText("Sent")).not.toBeInTheDocument();
  });

  it("hides the previous employee while a new detail route is loading", async () => {
    let rejectNextEmployee!: (reason: Error) => void;
    vi.mocked(employeeApi.fetchEmployee).mockImplementation((id) =>
      id === "emp-1"
        ? Promise.resolve(mockEmployee)
        : new Promise((_, reject) => {
            rejectNextEmployee = reject;
          })
    );
    render(
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/employees/emp-1"]}>
          <Link to="/employees/emp-2">Next employee</Link>
          <Routes>
            <Route path="/employees/:id" element={<EmployeeDetail />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    );
    expect(
      await screen.findByRole("heading", { name: "John Doe" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /next employee/i }));

    expect(
      await screen.findByText(/loading employee details/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "John Doe" })
    ).not.toBeInTheDocument();

    await act(async () => {
      rejectNextEmployee(new Error("Employee 2 failed to load"));
    });
    expect(await screen.findByText("Employee 2 failed to load")).toBeVisible();
  });

  const nextEmployee: Employee = employeeFixture({
    ...mockEmployee,
    id: "emp-2",
    employee_number: "E002",
    first_name: "Jane",
    last_name: "Roe",
    full_name: "Jane Roe",
    email: "jane.roe@secpal.dev",
  });

  function mockRouteEmployees(firstEmployee: Employee) {
    vi.mocked(employeeApi.fetchEmployee).mockImplementation(async (id) =>
      id === "emp-1" ? firstEmployee : nextEmployee
    );
  }

  async function changeToNextEmployee() {
    const nextEmployeeLink = document.querySelector<HTMLAnchorElement>(
      'a[href="/employees/emp-2"]'
    );
    expect(nextEmployeeLink).not.toBeNull();
    fireEvent.click(nextEmployeeLink!);
    expect(
      await screen.findByRole("heading", { name: "Jane Roe" })
    ).toBeInTheDocument();
  }

  it("ignores an onboarding completion after the employee route changes", async () => {
    const confirmation = deferred<Employee>();
    mockRouteEmployees({
      ...mockEmployee,
      status: "pre_contract",
      onboarding_completed: true,
      onboarding_workflow: { status: "submitted_for_review" },
    });
    vi.mocked(employeeApi.confirmEmployeeOnboarding).mockReturnValue(
      confirmation.promise
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithRouteChange();

    fireEvent.click(
      await screen.findByRole("button", { name: /confirm onboarding/i })
    );
    await waitFor(() =>
      expect(employeeApi.confirmEmployeeOnboarding).toHaveBeenCalledWith(
        "emp-1",
        undefined
      )
    );
    await changeToNextEmployee();

    await act(async () => confirmation.resolve(mockEmployee));

    expect(employeeApi.fetchEmployee).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("heading", { name: "Jane Roe" })
    ).toBeInTheDocument();
  });

  it("keeps a new contact dialog independent from a stale contact error", async () => {
    const update = deferred<Employee>();
    mockRouteEmployees(mockEmployee);
    vi.mocked(employeeApi.updateEmployee).mockReturnValue(update.promise);
    renderWithRouteChange();

    await screen.findByRole("heading", { name: "John Doe" });
    fireEvent.click(await screen.findByRole("button", { name: /^contact$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /edit email/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^save$/i }));
    await waitFor(() =>
      expect(employeeApi.updateEmployee).toHaveBeenCalledWith("emp-1", {
        email: "john.doe@secpal.dev",
      })
    );

    await changeToNextEmployee();
    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /edit email/i }));
    expect(screen.getByRole("button", { name: /^save$/i })).toBeEnabled();

    await act(async () =>
      update.reject(new Error("Employee 1 contact failed"))
    );

    expect(
      screen.queryByText("Employee 1 contact failed")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: /edit email/i })
    ).toBeInTheDocument();
  });

  it("renders the migrated shadcn/Base UI detail surface with dark-mode classes", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    const detailCard = document.querySelector('[data-slot="card"]');
    expect(detailCard).toHaveClass("bg-card", "text-card-foreground");

    const statusBadge = document.querySelector(
      '[data-slot="employee-status-badge"]'
    );
    expect(statusBadge).toHaveClass("dark:bg-lime-400/10");

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(screen.getByRole("button", { name: /edit email/i }));

    const dialogContent = await screen.findByRole("dialog", {
      name: /edit email/i,
    });
    expect(dialogContent).toHaveAttribute("data-slot", "dialog-content");
    expect(dialogContent).toHaveClass("bg-background", "text-foreground");
    expect(screen.getByLabelText(/^email$/i)).toHaveAttribute(
      "data-slot",
      "input"
    );
  });

  it("should render contact details in the contacts tab", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));

    expect(screen.getByText("john.doe@secpal.dev")).toBeInTheDocument();
    expect(screen.getByText("+1234567890")).toBeInTheDocument();
    expect(
      screen.getByText("No postal address stored yet.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("No emergency contacts stored yet.")
    ).toBeInTheDocument();
  });

  it("keeps detail secondary text and muted contact empty states on canonical theme tokens", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    const employeeNumber = screen.getAllByText("E001")[0];
    expect(employeeNumber).toHaveClass("text-muted-foreground");

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));

    expect(screen.getByText("No postal address stored yet.")).toHaveClass(
      "text-muted-foreground"
    );
    expect(screen.getByText("No emergency contacts stored yet.")).toHaveClass(
      "text-muted-foreground"
    );
  });

  it("renders a subsection skeleton while qualifications load", async () => {
    vi.mocked(qualificationApi.fetchEmployeeQualifications).mockImplementation(
      () => new Promise(() => {})
    );

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^qualifications$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^qualifications$/i }));

    expect(
      screen.getByRole("status", {
        name: /loading employee qualifications/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "John Doe" })
    ).toBeInTheDocument();
  });

  it("should open contacts tab when URL hash is #contacts", async () => {
    render(
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/employees/emp-1#contacts"]}>
          <Routes>
            <Route path="/employees/:id" element={<EmployeeDetail />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("john.doe@secpal.dev")).toBeInTheDocument();
    });
  });

  it("follows a same-record fragment navigation to another tab", async () => {
    render(
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/employees/emp-1#contacts"]}>
          <Link to="#profile">Profile permalink</Link>
          <Routes>
            <Route path="/employees/:id" element={<EmployeeDetail />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    );

    expect(await screen.findByText("john.doe@secpal.dev")).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: "Profile permalink" }));

    expect(await screen.findByText("BWR Status")).toBeVisible();
    expect(screen.queryByText("john.doe@secpal.dev")).not.toBeInTheDocument();
    expect(employeeApi.fetchEmployee).toHaveBeenCalledTimes(1);
  });

  it("should allow switching tabs after loading from #contacts hash", async () => {
    render(
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/employees/emp-1#contacts"]}>
          <Routes>
            <Route path="/employees/:id" element={<EmployeeDetail />} />
          </Routes>
        </MemoryRouter>
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("john.doe@secpal.dev")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^profile$/i }));

    await waitFor(() => {
      expect(screen.queryByText("john.doe@secpal.dev")).not.toBeInTheDocument();
    });
    expect(screen.getByText("BWR Status")).toBeInTheDocument();
  });

  it("should edit email from the contacts tab row overlay", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(screen.getByRole("button", { name: /edit email/i }));

    await waitFor(() => {
      expect(screen.getByText("Edit Email")).toBeInTheDocument();
    });

    const input = screen.getByDisplayValue("john.doe@secpal.dev");
    fireEvent.change(input, { target: { value: "max@mustermann.de" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(employeeApi.updateEmployee).toHaveBeenCalledWith("emp-1", {
        email: "max@mustermann.de",
      });
    });
  });

  it("should edit postal address from the contacts tab row overlay", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /edit postal address/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Postal Address")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^Street$/i), {
      target: { value: "Musterstraße" },
    });
    fireEvent.change(screen.getByLabelText(/^House Number$/i), {
      target: { value: "12A" },
    });
    fireEvent.change(screen.getByLabelText(/^Postal Code$/i), {
      target: { value: "10115" },
    });
    fireEvent.change(screen.getByLabelText(/^City$/i), {
      target: { value: "Berlin" },
    });
    // Country is now a searchable combobox; the default draft country (DE) is kept
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(employeeApi.updateEmployee).toHaveBeenCalledWith("emp-1", {
        addresses: [
          {
            street: "Musterstraße",
            house_number: "12A",
            postal_code: "10115",
            city: "Berlin",
            supplement: null,
            country: "DE",
            resided_from: null,
            resided_until: null,
          },
        ],
      });
    });
  });

  it("should edit emergency contacts from the contacts tab row overlay", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));

    const editPhoneButton = screen.getByRole("button", { name: /edit phone/i });
    expect(editPhoneButton).toHaveClass("text-muted-foreground");
    expect(editPhoneButton.className).not.toContain("text-zinc-500");

    fireEvent.click(
      screen.getByRole("button", { name: /edit emergency contacts/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Emergency Contacts")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^Emergency Contact Name$/i), {
      target: { value: "Maria Mustermann" },
    });
    fireEvent.change(screen.getByLabelText(/^Emergency Contact Phone$/i), {
      target: { value: "+491234567890" },
    });
    fireEvent.change(
      screen.getByLabelText(/^Emergency Contact Relationship$/i),
      {
        target: { value: "Sister" },
      }
    );
    fireEvent.change(screen.getByLabelText(/^Emergency Contact Email$/i), {
      target: { value: "maria@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(employeeApi.updateEmployee).toHaveBeenCalledWith("emp-1", {
        emergency_contacts: [
          {
            name: "Maria Mustermann",
            relationship: "Sister",
            phone: "+491234567890",
            email: "maria@example.com",
            notes: null,
          },
        ],
      });
    });
  });

  it("should trim emergency contact email before validating in dialog edit flow", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /edit emergency contacts/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Emergency Contacts")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^Emergency Contact Name$/i), {
      target: { value: "Maria Mustermann" },
    });
    fireEvent.change(screen.getByLabelText(/^Emergency Contact Phone$/i), {
      target: { value: "+491234567890" },
    });
    fireEvent.change(screen.getByLabelText(/^Emergency Contact Email$/i), {
      target: { value: " maria@example.com " },
    });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(employeeApi.updateEmployee).toHaveBeenCalledWith("emp-1", {
        emergency_contacts: [
          {
            name: "Maria Mustermann",
            relationship: null,
            phone: "+491234567890",
            email: "maria@example.com",
            notes: null,
          },
        ],
      });
    });
  });

  it("should mark inline email input invalid when trying to save an empty value", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(screen.getByRole("button", { name: /edit email/i }));

    await waitFor(() => {
      expect(screen.getByText("Edit Email")).toBeInTheDocument();
    });

    const emailInput = screen.getByDisplayValue("john.doe@secpal.dev");
    fireEvent.change(emailInput, { target: { value: "" } });
    fireEvent.submit(
      document.querySelector("form.contents") as HTMLFormElement
    );

    await waitFor(() => {
      expect(emailInput).toHaveAttribute("aria-invalid", "true");
    });
    expect(employeeApi.updateEmployee).not.toHaveBeenCalled();
  });

  it("should validate emergency contact fields and support add/remove in dialog edit flow", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /edit emergency contacts/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Emergency Contacts")).toBeInTheDocument();
    });
    vi.spyOn(HTMLFormElement.prototype, "reportValidity").mockReturnValue(true);
    const dialogForm = document.querySelector(
      "form.contents"
    ) as HTMLFormElement;

    fireEvent.click(screen.getByRole("button", { name: /add contact/i }));
    expect(screen.getAllByLabelText(/^Emergency Contact Name$/i)).toHaveLength(
      2
    );

    const emergencyName = screen.getAllByLabelText(
      /^Emergency Contact Name$/i
    )[0]!;
    const emergencyPhone = screen.getAllByLabelText(
      /^Emergency Contact Phone$/i
    )[0]!;
    const emergencyEmail = screen.getAllByLabelText(
      /^Emergency Contact Email$/i
    )[0]!;
    const emergencyNotes = screen.getAllByLabelText(
      /^Emergency Contact Notes$/i
    )[0]!;

    fireEvent.change(emergencyPhone, { target: { value: "+49111111111" } });
    fireEvent.submit(dialogForm);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Emergency contact name is required."
      );
    });
    expect(emergencyName).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(emergencyName, { target: { value: "Maria Muster" } });
    fireEvent.change(emergencyPhone, { target: { value: "" } });
    fireEvent.submit(dialogForm);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Emergency contact phone is required."
      );
    });
    expect(emergencyPhone).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(emergencyPhone, { target: { value: "+49111111111" } });
    fireEvent.change(emergencyEmail, { target: { value: "broken-email" } });
    fireEvent.submit(dialogForm);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Please enter a valid emergency contact email."
      );
    });
    expect(emergencyEmail).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(emergencyEmail, {
      target: { value: "maria@example.com" },
    });
    fireEvent.change(emergencyNotes, {
      target: { value: "Reach after 18:00" },
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: /remove contact/i })[0]!
    );
    expect(screen.getAllByLabelText(/^Emergency Contact Name$/i)).toHaveLength(
      1
    );
  });

  it("should show fallback error when contact field update fails with unknown error", async () => {
    vi.mocked(employeeApi.updateEmployee).mockRejectedValueOnce({});

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(screen.getByRole("button", { name: /edit phone/i }));

    await waitFor(() => {
      expect(screen.getByText("Edit Phone")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByDisplayValue("+1234567890"), {
      target: { value: "+491701234567" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Failed to update contact field."
      );
    });
  });

  it("should clear dialog errors when closing with cancel", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /edit emergency contacts/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Emergency Contacts")).toBeInTheDocument();
    });
    vi.spyOn(HTMLFormElement.prototype, "reportValidity").mockReturnValue(true);
    const dialogForm = document.querySelector(
      "form.contents"
    ) as HTMLFormElement;

    fireEvent.change(screen.getByLabelText(/^Emergency Contact Phone$/i), {
      target: { value: "+491701112233" },
    });
    fireEvent.submit(dialogForm);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Emergency contact name is required."
      );
    });

    fireEvent.click(screen.getAllByRole("button", { name: /^cancel$/i })[0]!);

    await waitFor(() => {
      expect(
        screen.queryByText("Emergency contact name is required.")
      ).not.toBeInTheDocument();
    });
  });

  it("should display active status badge", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(screen.getByText("Active")).toBeInTheDocument();
    });
  });

  it("should display applicant status badge", async () => {
    vi.mocked(employeeApi.fetchEmployee).mockResolvedValue({
      ...mockEmployee,
      status: "applicant",
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(screen.getAllByText("Applicant").length).toBeGreaterThan(0);
    });
  });

  it("should fall back to the raw status label for unknown values", async () => {
    vi.mocked(employeeApi.fetchEmployee).mockResolvedValue({
      ...mockEmployee,
      status: "archived" as Employee["status"],
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(screen.getByText("archived")).toBeInTheDocument();
    });
  });

  it("should render placeholders for nullable employee profile fields", async () => {
    vi.mocked(employeeApi.fetchEmployee).mockResolvedValue({
      ...mockEmployee,
      date_of_birth: null,
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    expect(screen.getByText("-")).toBeVisible();
  });

  it("should display error on fetch failure", async () => {
    vi.mocked(employeeApi.fetchEmployee).mockRejectedValue(
      new Error("Not found")
    );

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /error/i })
      ).toBeInTheDocument();
      expect(screen.getByText(/not found/i)).toBeInTheDocument();
    });

    expect(screen.getByRole("alert")).toHaveClass(
      "border-destructive/30",
      "bg-destructive/10"
    );
    expect(screen.getByRole("alert")).toHaveClass("text-foreground");
    expect(screen.getByText(/error loading employee/i)).toHaveAttribute(
      "data-slot",
      "alert-title"
    );
  });

  it("should have back to employees link", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    const backLink = screen.getByRole("link", {
      name: /back to employees/i,
    });
    expect(backLink).toHaveAttribute("href", "/employees");
  });

  it("should have edit button link", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    const editLink = screen.getByRole("link", { name: /^edit$/i });
    expect(editLink).toHaveAttribute("href", "/employees/emp-1/edit");
  });

  it("should use contacts edit page from top edit button in contacts tab", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    const editLink = screen.getByRole("link", { name: /^edit$/i });
    expect(editLink).toHaveAttribute("href", "/employees/emp-1/edit/contacts");
  });

  it("should display loading state", () => {
    vi.mocked(employeeApi.fetchEmployee).mockImplementation(
      () => new Promise(() => {})
    );

    renderWithProviders("emp-1");

    expect(
      screen.getByRole("status", { name: /loading employee details/i })
    ).toBeInTheDocument();
  });

  it("should show confirm onboarding button for submitted onboarding dossiers", async () => {
    vi.mocked(employeeApi.fetchEmployee).mockResolvedValue({
      ...mockEmployee,
      status: "pre_contract",
      onboarding_completed: true,
      onboarding_workflow: {
        status: "submitted_for_review",
      },
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /confirm onboarding/i })
      ).toBeInTheDocument();
    });
  });

  it("should translate confirm onboarding button text to German", async () => {
    await act(async () => {
      i18n.activate("de");
    });

    vi.mocked(employeeApi.fetchEmployee).mockResolvedValue({
      ...mockEmployee,
      status: "pre_contract",
      onboarding_completed: true,
      onboarding_workflow: {
        status: "submitted_for_review",
      },
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /onboarding bestätigen/i })
      ).toBeInTheDocument();
    });

    await act(async () => {
      i18n.activate("en");
    });
  });

  it("should confirm onboarding dossier and reload the employee", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);

    vi.mocked(employeeApi.fetchEmployee)
      .mockResolvedValueOnce({
        ...mockEmployee,
        status: "pre_contract",
        onboarding_completed: true,
        onboarding_workflow: {
          status: "submitted_for_review",
        },
      })
      .mockResolvedValueOnce({
        ...mockEmployee,
        status: "pre_contract",
        onboarding_completed: true,
        onboarding_workflow: {
          status: "ready_for_activation",
        },
      });

    vi.mocked(employeeApi.confirmEmployeeOnboarding).mockResolvedValue({
      ...mockEmployee,
      status: "pre_contract",
      onboarding_completed: true,
      onboarding_workflow: {
        status: "ready_for_activation",
      },
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /confirm onboarding/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /confirm onboarding/i })
    );

    await waitFor(() => {
      expect(employeeApi.confirmEmployeeOnboarding).toHaveBeenCalledWith(
        "emp-1",
        undefined
      );
    });

    vi.restoreAllMocks();
  });

  it("should display Error failures from confirm onboarding", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});

    vi.mocked(employeeApi.fetchEmployee).mockResolvedValue({
      ...mockEmployee,
      status: "pre_contract",
      onboarding_completed: true,
      onboarding_workflow: {
        status: "submitted_for_review",
      },
    });

    vi.mocked(employeeApi.confirmEmployeeOnboarding).mockRejectedValueOnce(
      new Error("Confirm failed")
    );

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /confirm onboarding/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /confirm onboarding/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Confirm failed")).toBeInTheDocument();
    });

    vi.restoreAllMocks();
  });

  it("should display object-message failures from confirm onboarding", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});

    vi.mocked(employeeApi.fetchEmployee).mockResolvedValue({
      ...mockEmployee,
      status: "pre_contract",
      onboarding_completed: true,
      onboarding_workflow: {
        status: "submitted_for_review",
      },
    });

    vi.mocked(employeeApi.confirmEmployeeOnboarding).mockRejectedValueOnce({
      message: "Object confirm failure",
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /confirm onboarding/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /confirm onboarding/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Object confirm failure")).toBeInTheDocument();
    });

    vi.restoreAllMocks();
  });

  it("should display no qualifications message on canonical muted tokens", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    // Click Qualifications tab
    const qualificationsTab = screen.getByRole("button", {
      name: /qualifications/i,
    });
    fireEvent.click(qualificationsTab);

    await waitFor(() => {
      expect(
        screen.getByText(/no qualifications assigned/i)
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/no qualifications assigned/i)).toHaveClass(
      "text-muted-foreground"
    );
  });

  it("keeps emergency contact editor cards on canonical border tokens", async () => {
    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /^contact$/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^contact$/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /edit emergency contacts/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Edit Emergency Contacts")).toBeInTheDocument();
    });

    const editorCard = screen
      .getByLabelText(/^Emergency Contact Name$/i)
      .closest("div.rounded-md");

    expect(editorCard).toHaveClass("border-border");
    expect(editorCard).not.toHaveClass(
      "border-zinc-200",
      "dark:border-zinc-800"
    );
  });

  it("hides employee management actions without the matching capabilities", async () => {
    mockUseUserCapabilities.mockReturnValue({
      actions: {
        employees: {
          create: false,
          update: false,
          delete: false,
          activate: false,
          confirmOnboarding: false,
          terminate: false,
        },
      },
    });

    renderWithProviders("emp-1");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "John Doe" })
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("link", { name: /^edit$/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /terminate/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /activate/i })
    ).not.toBeInTheDocument();
  });
});
