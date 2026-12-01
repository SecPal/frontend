// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipContext } from "@/types/api";
import { useAuth } from "../hooks/useAuth";
import { useUserCapabilities } from "../hooks/useUserCapabilities";
import { apiFetch } from "../services/csrf";
import { authStorage } from "../services/storage";
import {
  membershipAuthorization,
  testMembershipId,
} from "../testUtils/membershipUiAuthorizationFixture";
import { AuthProvider } from "./AuthContext";

vi.mock("../platform/appSurface", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../platform/appSurface")>()),
  isAndroidSurface: true,
}));
vi.mock("../services/csrf");

const first = testMembershipId;
const second = "0193c0c4-9c00-7000-8000-000000000002";
const identity = {
  id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
  name: "External User",
  email: "external@example.test",
  emailVerified: true,
  permissions: ["employees.*", "customers.*", "establishments.*"],
};

function context(selected: string): MembershipContext {
  return {
    preference: "ask",
    memberships: [
      {
        membership_id: first,
        tenant_name: "First",
        status: "active",
        selected: selected === first,
      },
      {
        membership_id: second,
        tenant_name: "Second",
        status: "active",
        selected: selected === second,
      },
    ],
  };
}

function installBridge() {
  const bridge = {
    login: vi.fn(),
    getCurrentUser: vi.fn().mockResolvedValue(identity),
    logout: vi.fn(),
    getMembershipContext: vi.fn().mockResolvedValue(context(first)),
    selectMembership: vi.fn().mockResolvedValue(context(second)),
    getMembershipUiAuthorization: vi.fn(),
  };
  vi.stubGlobal("SecPalNativeAuthBridge", bridge);
  return bridge;
}

function WorkAccess() {
  const auth = useAuth();
  const capabilities = useUserCapabilities();
  return (
    <>
      <p>{auth.user?.email}</p>
      <p>
        {
          auth.membershipContext?.memberships.find((entry) => entry.selected)
            ?.tenant_name
        }
      </p>
      {capabilities.employees && <p>Employees available</p>}
      {capabilities.employees && (
        <input key={auth.membershipGeneration} aria-label="Employee draft" />
      )}
      {capabilities.organization && <p>Organization available</p>}
      {capabilities.customers && <p>Customers available</p>}
      {capabilities.actions.customers.create && (
        <p>Customer creation available</p>
      )}
      <button
        onClick={() => void auth.selectMembership?.(second).catch(() => {})}
      >
        Switch
      </button>
    </>
  );
}

function renderWorkAccess() {
  return render(
    <AuthProvider>
      <WorkAccess />
    </AuthProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.spyOn(authStorage, "setUser").mockResolvedValue({ status: "persisted" });
});

afterEach(() => {
  expect(apiFetch).not.toHaveBeenCalled();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("native membership authorization", () => {
  it("restores independent identity and the server's scoped Employee, Organization and Customer features", async () => {
    const bridge = installBridge();
    bridge.getMembershipUiAuthorization.mockResolvedValue({
      authorization: membershipAuthorization({
        employees: "tenant",
        establishments: "scoped",
        customers: "scoped",
      }),
    });
    renderWorkAccess();

    expect(await screen.findByText(identity.email)).toBeVisible();
    expect(await screen.findByText("First")).toBeVisible();
    expect(await screen.findByText("Employees available")).toBeVisible();
    expect(screen.getByText("Organization available")).toBeVisible();
    expect(screen.getByText("Customers available")).toBeVisible();
    expect(screen.queryByText("Customer creation available")).toBeNull();
  });

  it("discards a late projection from the former membership and respects a denial in the new one", async () => {
    const bridge = installBridge();
    let finishOldProjection!: (value: unknown) => void;
    const oldProjection = new Promise((resolve) => {
      finishOldProjection = resolve;
    });
    bridge.getMembershipUiAuthorization
      .mockReturnValueOnce(oldProjection)
      .mockResolvedValue({ authorization: null });
    renderWorkAccess();

    expect(await screen.findByText("First")).toBeVisible();
    await waitFor(() =>
      expect(bridge.getMembershipUiAuthorization).toHaveBeenCalledOnce()
    );
    fireEvent.click(screen.getByRole("button", { name: "Switch" }));
    expect(await screen.findByText("Second")).toBeVisible();
    expect(bridge.selectMembership).toHaveBeenCalledWith(second);

    await act(async () =>
      finishOldProjection({
        authorization: membershipAuthorization({
          employees: "tenant",
          establishments: "tenant",
        }),
      })
    );
    expect(screen.queryByText("First")).toBeNull();
    expect(screen.queryByText("Employees available")).toBeNull();
    expect(screen.queryByText("Organization available")).toBeNull();
    expect(screen.getByText(identity.email)).toBeVisible();
  });

  it("withdraws authorization offline and rereads the native context after reconnecting", async () => {
    const bridge = installBridge();
    const network = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    bridge.getMembershipUiAuthorization
      .mockResolvedValueOnce({
        authorization: membershipAuthorization({ employees: "tenant" }),
      })
      .mockResolvedValue({ authorization: null });
    renderWorkAccess();

    expect(await screen.findByText("Employees available")).toBeVisible();
    network.mockReturnValue(false);
    fireEvent(window, new Event("offline"));
    expect(screen.queryByText("Employees available")).toBeNull();
    expect(screen.queryByText("First")).toBeNull();

    network.mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect(await screen.findByText("First")).toBeVisible();
    expect(bridge.getMembershipContext).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Employees available")).toBeNull();
  });

  it("preserves a draft during foreground revalidation of the same workspace", async () => {
    const bridge = installBridge();
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    bridge.getMembershipUiAuthorization.mockResolvedValue({
      authorization: membershipAuthorization({ employees: "tenant" }),
    });
    renderWorkAccess();

    const field = await screen.findByRole("textbox", {
      name: "Employee draft",
    });
    fireEvent.change(field, { target: { value: "draft still in memory" } });
    visibility.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));

    await waitFor(() =>
      expect(bridge.getMembershipContext).toHaveBeenCalledTimes(2)
    );
    expect(
      await screen.findByRole("textbox", { name: "Employee draft" })
    ).toHaveValue("draft still in memory");

    fireEvent.click(screen.getByRole("button", { name: "Switch" }));
    expect(await screen.findByText("Second")).toBeVisible();
    expect(
      screen.queryByRole("textbox", { name: "Employee draft" })
    ).toBeNull();
  });

  it("keeps the identity signed in when the native membership context is unavailable", async () => {
    const bridge = installBridge();
    bridge.getMembershipContext.mockResolvedValue({
      ...context(first),
      memberships: [{ membership_id: "invalid" }],
    });
    renderWorkAccess();

    expect(await screen.findByText(identity.email)).toBeVisible();
    await waitFor(() =>
      expect(bridge.getMembershipContext).toHaveBeenCalledOnce()
    );
    expect(screen.queryByText("First")).toBeNull();
    expect(screen.queryByText("Employees available")).toBeNull();
    expect(bridge.getMembershipUiAuthorization).not.toHaveBeenCalled();
  });
});
