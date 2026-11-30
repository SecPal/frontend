// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { employeeFixture } from "@/testUtils/employeeFixture";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { messages as enMessages } from "../../locales/en/messages.mjs";
import type { Employee, EmployeeListResponse } from "@/types/api";
import { EmployeeList } from "./EmployeeList";
import * as employeeApi from "../../services/employeeApi";
import { listEstablishments } from "@/services/establishmentApi";
import { establishmentFixture } from "@/testUtils/establishmentFixture";

const { mockUseUserCapabilities } = vi.hoisted(() => ({
  mockUseUserCapabilities: vi.fn(),
}));

// Mock the employee API
vi.mock("../../services/employeeApi");
vi.mock("@/services/establishmentApi", () => ({ listEstablishments: vi.fn() }));
vi.mock("../../hooks/useUserCapabilities", () => ({
  useUserCapabilities: mockUseUserCapabilities,
}));

// Helper to render with providers
const renderWithProviders = () => {
  i18n.load("en", enMessages);
  i18n.activate("en");
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter>
        <EmployeeList />
      </MemoryRouter>
    </I18nProvider>
  );
};

function setViewportMatchesDesktop(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches,
      media: "(min-width: 40rem)",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

async function selectOption(triggerName: RegExp, optionName: RegExp | string) {
  const trigger = screen.getByRole("combobox", { name: triggerName });
  await waitFor(() => expect(trigger).not.toBeDisabled());
  fireEvent.click(trigger, { button: 0 });

  const option = await screen.findByRole("option", { name: optionName });
  fireEvent.pointerDown(option, {
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(option, {
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
  });
  fireEvent.click(option, { button: 0 });
}

async function openSelect(triggerName: RegExp) {
  const trigger = screen.getByRole("combobox", { name: triggerName });
  fireEvent.click(trigger, { button: 0 });
}

const mockEmployees: Employee[] = [
  employeeFixture({
    id: "emp-1",
    employee_number: "E001",
    first_name: "John",
    last_name: "Doe",
    full_name: "John Doe",
    email: "john.doe@secpal.dev",
    phone: "+1234567890",
    date_of_birth: "1990-01-01",
    status: "active",
    created_at: "2025-01-01T00:00:00Z",
    updated_at: "2025-01-01T00:00:00Z",
  }),
  employeeFixture({
    id: "emp-2",
    employee_number: "E002",
    first_name: "Jane",
    last_name: "Smith",
    full_name: "Jane Smith",
    email: "jane.smith@secpal.dev",
    phone: "+0987654321",
    date_of_birth: "1992-05-15",
    status: "active",
    created_at: "2024-06-01T00:00:00Z",
    updated_at: "2024-06-01T00:00:00Z",
  }),
];

const mockResponse: EmployeeListResponse = {
  data: mockEmployees,
  meta: {
    current_page: 1,
    last_page: 1,
    per_page: 15,
    total: 2,
  },
};

describe("EmployeeList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setViewportMatchesDesktop(true);
    mockUseUserCapabilities.mockReturnValue({
      organization: true,
      actions: {
        employees: {
          create: true,
          update: true,
          delete: true,
          activate: true,
          confirmOnboarding: true,
          terminate: true,
        },
      },
    });
    vi.mocked(employeeApi.fetchEmployees)
      .mockReset()
      .mockResolvedValue(mockResponse);
    vi.mocked(listEstablishments).mockResolvedValue([
      establishmentFixture({ id: "establishment-1", name: "Engineering" }),
      establishmentFixture({ id: "establishment-2", name: "Design" }),
    ]);
  });

  it("should render employee list with table", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /employee management/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByText("John Doe")).toBeInTheDocument();
    expect(screen.getByText("john.doe@secpal.dev")).toBeInTheDocument();
    expect(screen.getByText("E001")).toBeInTheDocument();
    expect(screen.queryByText("legal-entity-1")).not.toBeInTheDocument();
    expect(screen.queryByText("establishment-1")).not.toBeInTheDocument();

    expect(screen.getByText("Jane Smith")).toBeInTheDocument();
    expect(screen.getByText("jane.smith@secpal.dev")).toBeInTheDocument();
    expect(screen.getByText("E002")).toBeInTheDocument();
  });

  it("renders employees as mobile cards on narrow viewports", async () => {
    setViewportMatchesDesktop(false);

    renderWithProviders();

    expect(await screen.findByText("John Doe")).toBeInTheDocument();
    expect(screen.getByText("john.doe@secpal.dev")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /view john doe/i })
    ).toHaveAttribute("href", "/employees/emp-1");
    expect(
      screen.queryByRole("columnheader", { name: /employee/i })
    ).not.toBeInTheDocument();
  });

  it("renders the migrated shadcn/Base UI list surface with light and dark classes", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    const filterCard = document.querySelector('[data-slot="card"]');
    expect(filterCard).toHaveClass("bg-card", "text-card-foreground");

    const statusTrigger = screen.getByRole("combobox", { name: /^status$/i });
    expect(statusTrigger).toHaveAttribute("data-slot", "select-trigger");
    expect(statusTrigger).toHaveClass("bg-background", "border-input");

    expect(
      document.querySelector('[data-slot="employee-table-shell"]')
    ).toBeInTheDocument();
  });

  it("should display status badges for employees", async () => {
    renderWithProviders();

    await waitFor(() => {
      // "Active" appears in status dropdown options + 2 employee badges
      expect(screen.getAllByText("Active").length).toBeGreaterThanOrEqual(2);
    });
  });

  it("should show applicant in status filters and badges", async () => {
    vi.mocked(employeeApi.fetchEmployees).mockResolvedValue({
      data: [{ ...mockEmployees[0]!, status: "applicant" }],
      meta: {
        current_page: 1,
        last_page: 1,
        per_page: 15,
        total: 1,
      },
    });

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getAllByText("Applicant").length).toBeGreaterThan(0);
    });

    await openSelect(/^status$/i);

    expect(
      await screen.findByRole("option", { name: /applicant/i })
    ).toBeInTheDocument();
  });

  it("should have Add Employee button", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /employee management/i })
      ).toBeInTheDocument();
    });

    const addButton = screen.getByRole("link", { name: /add employee/i });
    expect(addButton).toBeInTheDocument();
    expect(addButton).toHaveAttribute("href", "/employees/create");
  });

  it("hides the add employee CTA without create capability", async () => {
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

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("link", { name: /add employee/i })
    ).not.toBeInTheDocument();
  });

  it("keeps list feedback and pagination on canonical theme tokens", async () => {
    vi.mocked(employeeApi.fetchEmployees).mockRejectedValue(
      new Error("API Error")
    );

    renderWithProviders();

    const alert = await screen.findByText("Failed to load employees");
    expect(screen.queryByText("API Error")).not.toBeInTheDocument();
    const alertTitle = screen.getByText(/error loading employees/i);
    expect(alert.closest('[data-slot="alert"]')).toHaveClass(
      "border-destructive/30",
      "bg-destructive/10"
    );
    expect(alert.closest('[data-slot="alert"]')).toHaveClass("text-foreground");
    expect(alertTitle).toHaveAttribute("data-slot", "alert-title");
  });

  it("renders filters and table skeleton rows while initially loading", () => {
    vi.mocked(employeeApi.fetchEmployees).mockImplementation(
      () => new Promise(() => {})
    );

    const { container } = renderWithProviders();

    expect(
      screen.getByRole("heading", { name: /employee management/i })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/search/i)).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /employee #/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: /loading employees table/i })
    ).toBeInTheDocument();
    expect(
      container.querySelectorAll('[data-slot="skeleton"]').length
    ).toBeGreaterThan(0);
    expect(
      screen.queryByText(/^Loading employees\.\.\.$/i)
    ).not.toBeInTheDocument();
  });

  it("should display error message on fetch failure", async () => {
    vi.mocked(employeeApi.fetchEmployees).mockRejectedValue(
      new Error("Network error")
    );

    renderWithProviders();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /error loading employees/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/failed to load employees/i)).toBeInTheDocument();
  });

  it("should filter by status", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    await selectOption(/^status$/i, /^active$/i);

    await waitFor(() => {
      expect(employeeApi.fetchEmployees).toHaveBeenCalledWith(
        expect.objectContaining({ status: "active", page: 1 })
      );
    });
  });

  it("should filter by authorized establishment", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    fireEvent.change(await screen.findByLabelText(/^establishment$/i), {
      target: { value: "establishment-2" },
    });

    await waitFor(() => {
      expect(employeeApi.fetchEmployees).toHaveBeenCalledWith(
        expect.objectContaining({
          establishment_id: "establishment-2",
          page: 1,
        })
      );
    });
  });

  it("should handle search input", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    const searchInput = screen.getByRole("textbox", { name: /^search$/i });
    fireEvent.change(searchInput, {
      target: { value: " john.doe@secpal.dev " },
    });
    expect(employeeApi.fetchEmployees).not.toHaveBeenCalledWith(
      expect.objectContaining({ search: expect.anything() })
    );
    fireEvent.click(screen.getByRole("button", { name: /^search$/i }));

    await waitFor(() => {
      expect(employeeApi.fetchEmployees).toHaveBeenCalledWith(
        expect.objectContaining({ search: "john.doe@secpal.dev", page: 1 })
      );
    });
  });

  it("keeps existing rows visible while refreshing search results", async () => {
    vi.mocked(employeeApi.fetchEmployees)
      .mockResolvedValueOnce(mockResponse)
      .mockImplementationOnce(
        () =>
          new Promise<Awaited<ReturnType<typeof employeeApi.fetchEmployees>>>(
            () => {}
          )
      );

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    const searchInput = screen.getByRole("textbox", { name: /^search$/i });
    fireEvent.change(searchInput, { target: { value: "E002" } });
    fireEvent.click(screen.getByRole("button", { name: /^search$/i }));

    expect(screen.getByText("John Doe")).toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: /loading employees table/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: /employee #/i })
    ).toBeInTheDocument();
  });

  it("should navigate to employee detail on row click", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    // Find the row link by checking the table row
    const rows = screen.getAllByRole("row");
    const johnDoeRow = rows.find((row) =>
      row.textContent?.includes("John Doe")
    );
    expect(johnDoeRow).toBeInTheDocument();

    // The TableRow with href becomes a clickable link
    const link = johnDoeRow?.querySelector("a");
    expect(link).toHaveAttribute("href", "/employees/emp-1");
  });

  it("should display pagination when multiple pages", async () => {
    const paginatedResponse: EmployeeListResponse = {
      data: mockEmployees,
      meta: {
        current_page: 1,
        last_page: 3,
        per_page: 15,
        total: 45,
      },
    };
    vi.mocked(employeeApi.fetchEmployees).mockResolvedValue(paginatedResponse);

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    // Check pagination buttons are displayed
    expect(
      screen.getAllByRole("button", { name: /previous/i }).length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: /next/i }).length
    ).toBeGreaterThan(0);
    // "Showing" text appears in pagination (rendered for both mobile and desktop views)
    const showingElements = screen.getAllByText((_content, element) => {
      return element?.textContent?.includes("Showing") === true;
    });
    expect(showingElements.length).toBeGreaterThan(0);
  });

  it("uses the result total to paginate when the last page is omitted", async () => {
    const paginatedResponse: EmployeeListResponse = {
      data: mockEmployees,
      meta: {
        current_page: 1,
        per_page: 15,
        total: 45,
      },
    };
    vi.mocked(employeeApi.fetchEmployees).mockResolvedValue(paginatedResponse);

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    const nextButtons = screen.getAllByRole("button", { name: /next/i });
    fireEvent.click(nextButtons[0]!);

    await waitFor(() => {
      expect(employeeApi.fetchEmployees).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2 })
      );
    });
  });

  it("should disable previous button on first page", async () => {
    const paginatedResponse: EmployeeListResponse = {
      data: mockEmployees,
      meta: {
        current_page: 1,
        last_page: 3,
        per_page: 15,
        total: 45,
      },
    };
    vi.mocked(employeeApi.fetchEmployees).mockResolvedValue(paginatedResponse);

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    const previousButtons = screen.getAllByRole("button", {
      name: /previous/i,
    });
    previousButtons.forEach((button) => {
      expect(button).toBeDisabled();
    });
  });

  it("should have view buttons for each employee", async () => {
    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("John Doe")).toBeInTheDocument();
    });

    const viewButtons = screen.getAllByRole("link", { name: /view/i });
    expect(viewButtons.length).toBe(2);
    expect(viewButtons[0]).toHaveAttribute("href", "/employees/emp-1");
    expect(viewButtons[1]).toHaveAttribute("href", "/employees/emp-2");
  });

  it("should handle non-Error object errors on fetch failure", async () => {
    vi.mocked(employeeApi.fetchEmployees).mockRejectedValue({
      message: "Custom error object",
    });

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText("Failed to load employees")).toBeInTheDocument();
      expect(
        screen.queryByText(/custom error object/i)
      ).not.toBeInTheDocument();
    });
  });

  it("should show pagination info text correctly", async () => {
    const paginatedResponse: EmployeeListResponse = {
      data: mockEmployees,
      meta: {
        current_page: 2,
        last_page: 5,
        per_page: 15,
        total: 62,
      },
    };
    vi.mocked(employeeApi.fetchEmployees).mockResolvedValue(paginatedResponse);

    renderWithProviders();

    await waitFor(() => {
      expect(screen.getByText(/showing/i)).toBeInTheDocument();
      expect(screen.getByText(/16/i)).toBeInTheDocument(); // Start: (2-1)*15+1 = 16
      expect(screen.getByText(/30/i)).toBeInTheDocument(); // End: min(2*15, 62) = 30
      expect(screen.getByText(/62/i)).toBeInTheDocument(); // Total
    });
  });
});
