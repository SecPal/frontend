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
import {
  authLifecycle,
  BROWSER_SESSION_TRANSITION_TIMEOUT_MS,
} from "../lib/authLifecycle";
import { clearMembershipClientState } from "../lib/clientStateCleanup";
import { AuthApiError } from "../services/AuthApiError";
import * as api from "../services/authApi";
import { authStorage } from "../services/storage";
import { installSerializedWebLocks } from "../testUtils/serializedWebLocks";
import { AuthProvider } from "./AuthContext";

vi.mock("../services/authApi", async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  getCurrentUser: vi.fn(),
  getMembershipContext: vi.fn(),
  selectBrowserMembership: vi.fn(),
}));

vi.mock("../lib/clientStateCleanup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/clientStateCleanup")>()),
  clearMembershipClientState: vi.fn().mockResolvedValue(undefined),
}));

const identity = {
  id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
  name: "External User",
  email: "external@example.test",
  emailVerified: true,
};
const membershipA = {
  membership_id: "0193c0c4-9c00-7000-8000-000000000001",
  tenant_name: "First",
  status: "active",
  selected: false,
} as const;
const membershipB = {
  membership_id: "0193c0c4-9c00-7000-8000-000000000002",
  tenant_name: "Second",
  status: "active",
  selected: false,
} as const;

function context(selected: "first" | "second" | null): MembershipContext {
  return {
    preference: "ask",
    memberships: [
      { ...membershipA, selected: selected === "first" },
      { ...membershipB, selected: selected === "second" },
    ],
  };
}

function WorkAccess() {
  const auth = useAuth();
  return (
    <>
      <p>{auth.user?.email}</p>
      <output data-testid="session-status">
        {auth.isLoading
          ? "Loading"
          : (auth.bootstrapRecoveryReason ?? "Settled")}
      </output>
      <button onClick={auth.retryBootstrap}>Retry session</button>
      <output data-testid="work-context">
        {auth.membershipContext?.memberships.find((entry) => entry.selected)
          ?.tenant_name ?? "No work context"}
      </output>
      <button
        onClick={() => {
          void auth
            .selectMembership?.(membershipB.membership_id)
            .catch(() => {});
        }}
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

describe("Browser membership ownership", () => {
  let restoreWebLocks: () => void;
  let online: boolean;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    online = true;
    window.history.replaceState({}, "", "/");
    document.cookie = "XSRF-TOKEN=test-csrf-token;path=/";
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    restoreWebLocks = installSerializedWebLocks();
    vi.spyOn(authStorage, "setUser").mockResolvedValue({ status: "persisted" });
    vi.mocked(api.getCurrentUser).mockResolvedValue(identity);
    vi.mocked(api.getMembershipContext).mockResolvedValue(context("first"));
  });

  afterEach(() => {
    cleanup();
    restoreWebLocks();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("restores an external user with global identity and an explicitly selected membership", async () => {
    renderWorkAccess();

    expect(await screen.findByText(identity.email)).toBeVisible();
    expect(screen.getByTestId("work-context")).toHaveTextContent("First");
    expect(api.getMembershipContext).toHaveBeenCalledOnce();
  });

  it("withdraws old access before clearing client state and waits for an authoritative read", async () => {
    let permitCleanup: () => void = () => {};
    vi.mocked(clearMembershipClientState).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          permitCleanup = resolve;
        })
    );
    vi.mocked(api.selectBrowserMembership).mockResolvedValue(context("second"));
    renderWorkAccess();
    await screen.findByText("First");

    fireEvent.click(screen.getByRole("button", { name: "Switch" }));
    expect(screen.getByTestId("work-context")).toHaveTextContent(
      "No work context"
    );
    await waitFor(() =>
      expect(clearMembershipClientState).toHaveBeenCalledOnce()
    );
    expect(api.selectBrowserMembership).not.toHaveBeenCalled();

    vi.mocked(api.getMembershipContext).mockResolvedValueOnce(
      context("second")
    );
    await act(async () => permitCleanup());
    expect(await screen.findByText("Second")).toBeVisible();
    expect(api.selectBrowserMembership).toHaveBeenCalledWith(
      membershipB.membership_id,
      expect.any(AbortSignal)
    );
  });

  it("uses fresh global-only context when a stale selection returns 409", async () => {
    vi.mocked(api.selectBrowserMembership).mockRejectedValue(
      new AuthApiError("Unavailable", undefined, 409, "MEMBERSHIP_UNAVAILABLE")
    );
    renderWorkAccess();
    await screen.findByText("First");

    vi.mocked(api.getMembershipContext).mockResolvedValue(context(null));
    fireEvent.click(screen.getByRole("button", { name: "Switch" }));
    await waitFor(() =>
      expect(api.getMembershipContext).toHaveBeenCalledTimes(2)
    );
    expect(screen.getByTestId("work-context")).toHaveTextContent(
      "No work context"
    );
    expect(screen.getByText(identity.email)).toBeVisible();
  });

  it("hides browser work on disconnect and checks the session before reconnecting", async () => {
    renderWorkAccess();
    await screen.findByText("First");

    act(() => {
      online = false;
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByTestId("work-context")).toHaveTextContent(
      "No work context"
    );

    vi.mocked(api.getMembershipContext).mockResolvedValue(context("second"));
    act(() => {
      online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText("First")).not.toBeInTheDocument();
    expect(await screen.findByText("Second")).toBeVisible();
    expect(api.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it("keeps an abandoned session fenced through failed cleanup and retries before reading authority", async () => {
    const abandoned = "pending:abandoned-session";
    localStorage.setItem("secpal_browser_session_generation", abandoned);
    const failedCleanup = new Error("Unable to clear prior scope");
    vi.mocked(clearMembershipClientState)
      .mockRejectedValueOnce(failedCleanup)
      .mockRejectedValueOnce(failedCleanup)
      .mockRejectedValueOnce(failedCleanup);

    renderWorkAccess();
    await waitFor(() =>
      expect(clearMembershipClientState).toHaveBeenCalledOnce()
    );
    expect(authLifecycle.browserSessionGeneration()).toBe(abandoned);
    expect(screen.getByTestId("session-status")).toHaveTextContent("network");
    expect(api.getCurrentUser).not.toHaveBeenCalled();

    const otherTabOperation = vi.fn().mockResolvedValue(undefined);
    await expect(
      authLifecycle.changeBrowserSession(otherTabOperation)
    ).rejects.toBe(failedCleanup);
    expect(otherTabOperation).not.toHaveBeenCalled();
    expect(authLifecycle.browserSessionGeneration()).toBe(abandoned);

    fireEvent.click(screen.getByRole("button", { name: "Retry session" }));
    await waitFor(() =>
      expect(clearMembershipClientState).toHaveBeenCalledTimes(3)
    );
    expect(authLifecycle.browserSessionGeneration()).toBe(abandoned);
    expect(api.getMembershipContext).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry session" }));
    expect(await screen.findByText("First")).toBeVisible();
    expect(clearMembershipClientState).toHaveBeenCalledTimes(4);
    expect(authLifecycle.browserSessionGeneration()).not.toMatch(/^pending:/);
    expect(api.getCurrentUser).toHaveBeenCalledOnce();
  });

  it("settles the browser while offline when the initial authority read loses ownership", async () => {
    let finishOldRead: (value: typeof identity) => void = () => {};
    vi.mocked(api.getCurrentUser).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOldRead = resolve;
        })
    );
    renderWorkAccess();
    await waitFor(() => expect(api.getCurrentUser).toHaveBeenCalledOnce());
    expect(screen.getByTestId("session-status")).toHaveTextContent("Loading");

    act(() => {
      online = false;
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByTestId("session-status")).toHaveTextContent("Settled");
    await act(async () => finishOldRead(identity));
    expect(api.getMembershipContext).not.toHaveBeenCalled();
    expect(screen.getByTestId("work-context")).toHaveTextContent(
      "No work context"
    );

    vi.mocked(api.getMembershipContext).mockResolvedValue(context("second"));
    act(() => {
      online = true;
      window.dispatchEvent(new Event("online"));
    });
    expect(await screen.findByText("Second")).toBeVisible();
    expect(api.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it("rejects a concurrent switch started against a superseded browser generation", async () => {
    const initial = authLifecycle.browserSessionGeneration();
    const stale = vi.fn();
    let permitFirst: () => void = () => {};
    const first = authLifecycle.changeBrowserSession(
      () =>
        new Promise<void>((resolve) => {
          permitFirst = resolve;
        }),
      { expectedGeneration: initial }
    );
    const second = authLifecycle.changeBrowserSession(stale, {
      expectedGeneration: initial,
    });
    const rejection = expect(second).rejects.toMatchObject({
      name: "AbortError",
    });

    await waitFor(() =>
      expect(authLifecycle.browserSessionGeneration()).toMatch(/^pending:/)
    );
    permitFirst();
    await first;
    await rejection;
    expect(stale).not.toHaveBeenCalled();
  });
  it("cancels a stalled browser transition and releases the shared lock", async () => {
    vi.useFakeTimers();
    let observeStart: (signal: AbortSignal) => void = () => {};
    const started = new Promise<AbortSignal>((resolve) => {
      observeStart = resolve;
    });
    try {
      const pending = authLifecycle.changeBrowserSession((signal) => {
        observeStart(signal);
        return new Promise<void>(() => {});
      });
      const rejection = expect(pending).rejects.toMatchObject({
        name: "TimeoutError",
      });
      const signal = await started;
      expect(authLifecycle.browserSessionGeneration()).toMatch(/^pending:/);

      await vi.advanceTimersByTimeAsync(BROWSER_SESSION_TRANSITION_TIMEOUT_MS);
      await rejection;
      expect(signal.aborted).toBe(true);
      await expect(
        authLifecycle.changeBrowserSession(async () => true)
      ).resolves.toMatchObject({ value: true });
      expect(authLifecycle.browserSessionGeneration()).not.toMatch(/^pending:/);
    } finally {
      vi.useRealTimers();
    }
  });
  it("cancels a queued browser transition before it can replace the current generation", async () => {
    vi.useFakeTimers();
    let release: () => void = () => {};
    const held = navigator.locks.request(
      "secpal-browser-session-transition",
      { mode: "exclusive" },
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );
    const originalGeneration = authLifecycle.browserSessionGeneration();
    const operation = vi.fn().mockResolvedValue(undefined);
    try {
      const queued = authLifecycle.changeBrowserSession(operation);
      const rejection = expect(queued).rejects.toMatchObject({
        name: "TimeoutError",
      });
      await vi.advanceTimersByTimeAsync(BROWSER_SESSION_TRANSITION_TIMEOUT_MS);
      await rejection;
      release();
      await held;
      await vi.runOnlyPendingTimersAsync();
      expect(operation).not.toHaveBeenCalled();
      expect(authLifecycle.browserSessionGeneration()).toBe(originalGeneration);
    } finally {
      release();
      vi.useRealTimers();
    }
  });
});
