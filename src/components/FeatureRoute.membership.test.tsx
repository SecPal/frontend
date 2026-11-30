// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipUiAuthorization } from "@/types/api";
import type { AuthContextType } from "../contexts/auth-context";
import { useAuth } from "../hooks/useAuth";
import { useUserCapabilities } from "../hooks/useUserCapabilities";
import { getResourceUiAuthorization } from "../services/uiAuthorizationApi";
import { FeatureRoute } from "./FeatureRoute";

vi.mock("../hooks/useAuth");
vi.mock("../services/uiAuthorizationApi");

const membershipId = "0193c0c4-9c00-7000-8000-000000000001";
const employeeId = "0193c0c4-9c00-7000-8000-000000000002";
const i18n = setupI18n({ locale: "en", messages: { en: {} } });
const authorization: MembershipUiAuthorization = {
  context: {
    membership_id: membershipId,
    checked_at: "2026-11-30T07:00:00Z",
    expires_at: "2026-11-30T07:00:30Z",
  },
  collections: {
    customers: "scoped",
    sites: "none",
    employees: "none",
    establishments: "none",
    activity_logs: "none",
  },
  targetless_actions: [],
  administration: {
    read: "none",
    assign_permission: "none",
    assign_role: "none",
    assign_scope: "none",
    revoke: "none",
  },
};
const auth: AuthContextType = {
  user: {
    id: "global-user",
    name: "Example",
    email: "person@secpal.dev",
    emailVerified: true,
    permissions: ["customers.*", "sites.*"],
    hasSiteAccess: true,
  },
  isAuthenticated: true,
  isLoading: false,
  bootstrapRecoveryReason: null,
  login: vi.fn(),
  logout: vi.fn(),
  retryBootstrap: vi.fn(),
  hasOrganizationalAccess: vi.fn(),
  hasPermission: vi.fn(),
  membershipContext: {
    preference: "ask",
    memberships: [
      {
        membership_id: membershipId,
        status: "active",
        selected: true,
        tenant_name: "Example",
      },
    ],
  },
  uiAuthorization: { status: "ready", authorization },
};

function BrowserFeatureProbe() {
  const capabilities = useUserCapabilities();
  return (
    <>
      {capabilities.customers && <span>Customers available</span>}
      {capabilities.actions.customers.create && (
        <span>Customer creation available</span>
      )}
      {capabilities.sites && <span>Sites available</span>}
      {capabilities.actions.employees.update && (
        <span>Employee editing available</span>
      )}
    </>
  );
}

function renderEmployeeRoute() {
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={[`/employees/${employeeId}`]}>
        <Routes>
          <Route
            path="/employees/:id"
            element={
              <FeatureRoute
                feature="employees"
                resourceKind="employee"
                missingFeatureElement={<span>Unavailable</span>}
              >
                <span>Employee detail</span>
                <BrowserFeatureProbe />
              </FeatureRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue(auth);
});

describe("browser membership feature access", () => {
  it("enables the scoped Customer feature without inferring an unprojected permission", () => {
    render(<BrowserFeatureProbe />);
    expect(screen.getByText("Customers available")).toBeVisible();
    expect(
      screen.queryByText("Customer creation available")
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Sites available")).not.toBeInTheDocument();
  });

  it("fails closed when a projection is missing or bound to another membership", () => {
    vi.mocked(useAuth).mockReturnValue({
      ...auth,
      uiAuthorization: { status: "ready", authorization: null },
    });
    const { rerender } = render(<BrowserFeatureProbe />);
    expect(screen.queryByText("Customers available")).not.toBeInTheDocument();
    vi.mocked(useAuth).mockReturnValue({
      ...auth,
      uiAuthorization: {
        status: "ready",
        authorization: {
          ...authorization,
          context: { ...authorization.context, membership_id: employeeId },
        },
      },
    });
    rerender(<BrowserFeatureProbe />);
    expect(screen.queryByText("Customers available")).not.toBeInTheDocument();
  });

  it("admits an individually readable employee without collection access or edit capability", async () => {
    vi.mocked(getResourceUiAuthorization).mockResolvedValue({
      context: authorization.context,
      actions: [],
    });
    renderEmployeeRoute();
    expect(await screen.findByText("Employee detail")).toBeVisible();
    expect(
      screen.queryByText("Employee editing available")
    ).not.toBeInTheDocument();
    expect(getResourceUiAuthorization).toHaveBeenCalledWith(
      "employee",
      employeeId,
      expect.any(AbortSignal)
    );
  });

  it("denies a resource when the server returns no resource projection", async () => {
    vi.mocked(getResourceUiAuthorization).mockResolvedValue(null);
    renderEmployeeRoute();
    expect(await screen.findByText("Unavailable")).toBeVisible();
    expect(screen.queryByText("Employee detail")).not.toBeInTheDocument();
  });
});
