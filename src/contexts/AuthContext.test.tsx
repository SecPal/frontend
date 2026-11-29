// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { authLifecycle } from "../lib/authLifecycle";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import { AuthProvider, BOOTSTRAP_REVALIDATION_TIMEOUT_MS } from "./AuthContext";
import { useAuth } from "../hooks/useAuth";
import { getCurrentUser } from "../services/authApi";
import * as transport from "../services/authTransport";
import { sanitizePersistedAuthUser } from "../services/authState";
import { isOnline } from "../services/sessionEvents";
import {
  AUTH_VAULT_STORAGE_KEY,
  clearOfflineVaultSession,
  clearOfflineVaultTables,
  clearRecentAuthVaultKeyMaterials,
} from "../lib/offlineVault";
import {
  clearTrailingSensitiveClientState,
  clearDestructiveSensitiveClientState,
} from "../lib/clientStateCleanup";
import { authStorage } from "../services/storage";
import { resetPrefetchCache } from "../hooks/usePrefetch";
import { syncOfflineSessionAccess } from "../lib/serviceWorkerSession";
import { NATIVE_AUTH_LOGOUT_EVENT_NAME } from "../services/nativeAuthEvents";
import { installSerializedWebLocks } from "../testUtils/serializedWebLocks";

vi.mock("../services/authApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/authApi")>()),
  getCurrentUser: vi.fn(),
  getMembershipContext: vi.fn().mockResolvedValue({
    preference: "ask",
    memberships: [],
  }),
}));

vi.mock("../hooks/usePrefetch", async () => {
  const actual = await vi.importActual<typeof import("../hooks/usePrefetch")>(
    "../hooks/usePrefetch"
  );
  return {
    ...actual,
    resetPrefetchCache: vi.fn(),
  };
});

vi.mock("../lib/serviceWorkerSession", () => ({
  syncOfflineSessionAccess: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../lib/clientStateCleanup", () => ({
  clearDestructiveSensitiveClientState: mockClearSensitiveClientState,
  clearBrowserPushClientState: mockClearBrowserPushClientState,
  clearTrailingSensitiveClientState: vi.fn().mockResolvedValue(undefined),
}));

type SessionEventName = "session:expired" | "session:invalid";
type SessionEventHandler = () => void;
const sessionEventHandlers = new Map<SessionEventName, SessionEventHandler[]>();
let restoreSerializedWebLocks: (() => void) | null = null;

vi.mock("../services/sessionEvents", () => ({
  isOnline: vi.fn(() => false),
  sessionEvents: {
    on: vi.fn((event: SessionEventName, handler: SessionEventHandler) => {
      const list = sessionEventHandlers.get(event) ?? [];
      list.push(handler);
      sessionEventHandlers.set(event, list);
      return () => {
        const current = sessionEventHandlers.get(event) ?? [];
        sessionEventHandlers.set(
          event,
          current.filter((registered) => registered !== handler)
        );
      };
    }),
  },
}));

// Test component for permission checks
function PermissionTestComponent({ permission }: { permission?: string }) {
  const auth = useAuth();
  return (
    <div>
      {permission && (
        <span data-testid="hasPermission">
          {auth.hasPermission(permission) ? "true" : "false"}
        </span>
      )}
      <span data-testid="hasOrgAccess">
        {auth.hasOrganizationalAccess() ? "true" : "false"}
      </span>
      <span data-testid="isLoading">{String(auth.isLoading)}</span>
    </div>
  );
}

async function seedStoredUser(user: Record<string, unknown>) {
  const persistedUser = sanitizePersistedAuthUser({
    emailVerified: false,
    ...user,
  });

  if (!persistedUser) {
    throw new Error("Failed to seed persisted auth user for test");
  }

  await authStorage.setUser(persistedUser);
}

function mockNativeSnapshotTransport() {
  return vi.spyOn(transport, "getAuthTransport").mockReturnValue({
    kind: "native-bridge",
    login: vi.fn(),
    supportsPasskeyLogin: () => false,
    loginWithPasskey: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
    getCurrentUser: vi.fn().mockRejectedValue({ status: 401 }),
    isNetworkAvailable: async () => false,
  });
}

describe("AuthContext", () => {
  beforeEach(async () => {
    restoreSerializedWebLocks = installSerializedWebLocks();
    localStorage.clear();
    clearOfflineVaultSession();
    clearRecentAuthVaultKeyMaterials();
    await clearOfflineVaultTables();
    document.cookie = `XSRF-TOKEN=;expires=${new Date(0).toUTCString()};path=/`;
    document.cookie = "XSRF-TOKEN=test-csrf-token;path=/";
    sessionEventHandlers.clear();
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(isOnline).mockReturnValue(false);
    vi.mocked(resetPrefetchCache).mockClear();
    vi.mocked(syncOfflineSessionAccess).mockClear();
  });

  afterEach(async () => {
    try {
      await clearOfflineVaultTables();
      clearOfflineVaultSession();
      clearRecentAuthVaultKeyMaterials();
    } finally {
      restoreSerializedWebLocks?.();
      restoreSerializedWebLocks = null;
    }
  });

  describe("hasPermission", () => {
    beforeEach(() => {
      mockNativeSnapshotTransport();
    });
    afterEach(() => {
      if (vi.isMockFunction(transport.getAuthTransport)) {
        vi.mocked(transport.getAuthTransport).mockRestore();
      }
    });

    it("returns true for direct permission match", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read", "employees.create"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
      });
    });

    it("returns false when permission is not present", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.delete" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
        expect(screen.getByTestId("isLoading")).toHaveTextContent("false");
      });
    });

    it("returns true for wildcard permission match", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.*"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.delete" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
      });
    });

    it("does not match wildcard across different resources", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.*"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="shifts.read" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
        expect(screen.getByTestId("isLoading")).toHaveTextContent("false");
      });
    });

    it("returns false when user has no permissions", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
        expect(screen.getByTestId("isLoading")).toHaveTextContent("false");
      });
    });

    it("returns false when user is null", () => {
      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );

      expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
    });

    it("handles permission without dot separator", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["manage"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="manage" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
      });
    });
  });

  describe("native stored-snapshot bootstrap", () => {
    it("finishes when native connectivity never settles without clearing the stored session", async () => {
      const storedUser = {
        id: "1",
        name: "Native User",
        email: "native.user@secpal.dev",
        permissions: ["employees.read"],
      };
      await seedStoredUser(storedUser);

      const authGlobal = globalThis as {
        SecPalNativeAuthBridge?: unknown;
      };
      const originalNativeBridge = authGlobal.SecPalNativeAuthBridge;
      const nativeBridge = {
        login: vi.fn(),
        logout: vi.fn().mockResolvedValue(undefined),
        getCurrentUser: vi.fn(),
        isNetworkAvailable: vi.fn().mockReturnValue(new Promise(() => {})),
      };
      authGlobal.SecPalNativeAuthBridge = nativeBridge;
      const getUserSpy = vi
        .spyOn(authStorage, "getUser")
        .mockResolvedValue(storedUser);
      vi.useFakeTimers();

      function NativeBootstrapState() {
        const auth = useAuth();

        return (
          <div>
            <span data-testid="userEmail">{auth.user?.email ?? "none"}</span>
            <span data-testid="isLoading">{String(auth.isLoading)}</span>
          </div>
        );
      }

      try {
        render(
          <AuthProvider>
            <NativeBootstrapState />
          </AuthProvider>
        );

        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
        });

        expect(screen.getByTestId("userEmail")).toHaveTextContent(
          storedUser.email
        );
        expect(screen.getByTestId("isLoading")).toHaveTextContent("true");

        await act(async () => {
          await vi.advanceTimersByTimeAsync(BOOTSTRAP_REVALIDATION_TIMEOUT_MS);
        });

        expect(screen.getByTestId("isLoading")).toHaveTextContent("false");
        expect(nativeBridge.getCurrentUser).not.toHaveBeenCalled();
        expect(authStorage.hasStoredUser()).toBe(true);
      } finally {
        vi.useRealTimers();
        getUserSpy.mockRestore();
        if (originalNativeBridge === undefined) {
          delete authGlobal.SecPalNativeAuthBridge;
        } else {
          authGlobal.SecPalNativeAuthBridge = originalNativeBridge;
        }
      }
    });
  });

  describe("hasOrganizationalAccess", () => {
    beforeEach(() => {
      mockNativeSnapshotTransport();
    });
    afterEach(() => {
      if (vi.isMockFunction(transport.getAuthTransport)) {
        vi.mocked(transport.getAuthTransport).mockRestore();
      }
    });

    it("returns true when hasOrganizationalScopes is true", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        hasOrganizationalScopes: true,
      });

      render(
        <AuthProvider>
          <PermissionTestComponent />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasOrgAccess")).toHaveTextContent("true");
      });
    });

    it("returns false when hasOrganizationalScopes is false", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        hasOrganizationalScopes: false,
      });

      render(
        <AuthProvider>
          <PermissionTestComponent />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasOrgAccess")).toHaveTextContent("false");
        expect(screen.getByTestId("isLoading")).toHaveTextContent("false");
      });
    });

    it("returns false when hasOrganizationalScopes is undefined", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
      });

      render(
        <AuthProvider>
          <PermissionTestComponent />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasOrgAccess")).toHaveTextContent("false");
        expect(screen.getByTestId("isLoading")).toHaveTextContent("false");
      });
    });

    it("returns false when user is null", () => {
      render(
        <AuthProvider>
          <PermissionTestComponent />
        </AuthProvider>
      );

      expect(screen.getByTestId("hasOrgAccess")).toHaveTextContent("false");
    });
  });

  describe("login updates permission state", () => {
    beforeEach(() => {
      mockNativeSnapshotTransport();
    });
    afterEach(() => {
      if (vi.isMockFunction(transport.getAuthTransport)) {
        vi.mocked(transport.getAuthTransport).mockRestore();
      }
    });

    it("updates hasOrganizationalAccess after login", async () => {
      const LoginComponent = () => {
        const auth = useAuth();
        return (
          <div>
            <span data-testid="hasOrgAccess">
              {auth.hasOrganizationalAccess() ? "true" : "false"}
            </span>
            <button
              onClick={() =>
                auth.login({
                  id: "1",
                  name: "Test",
                  email: "test@test.com",
                  hasOrganizationalScopes: true,
                })
              }
            >
              Login
            </button>
          </div>
        );
      };

      render(
        <AuthProvider>
          <LoginComponent />
        </AuthProvider>
      );

      expect(screen.getByTestId("hasOrgAccess")).toHaveTextContent("false");

      act(() => {
        screen.getByText("Login").click();
      });

      await waitFor(() => {
        expect(screen.getByTestId("hasOrgAccess")).toHaveTextContent("true");
      });
    });
  });

  describe("login handoff after timed-out logout cleanup", () => {
    beforeEach(() => {
      mockNativeSnapshotTransport();
    });
    afterEach(() => {
      if (vi.isMockFunction(transport.getAuthTransport)) {
        vi.mocked(transport.getAuthTransport).mockRestore();
      }
    });

    function SessionSwitchComponent() {
      const auth = useAuth();

      return (
        <div>
          <span data-testid="userEmail">{auth.user?.email ?? "none"}</span>
          <button type="button" onClick={() => void auth.logout()}>
            Logout
          </button>
          <button
            type="button"
            onClick={() =>
              void auth.login({
                id: "2",
                name: "Next User",
                email: "next@secpal.dev",
              })
            }
          >
            Login Next User
          </button>
        </div>
      );
    }

    it("finishes destructive cleanup before persisting the next user when trailing logout cleanup times out", async () => {
      await seedStoredUser({
        id: "1",
        name: "Current User",
        email: "current@secpal.dev",
      });

      render(
        <AuthProvider>
          <SessionSwitchComponent />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("userEmail")).toHaveTextContent(
          "current@secpal.dev"
        );
      });

      const pushCleanupPromise = new Promise<void>(() => {});
      let onTrailingStarted!: () => void;
      const trailingStarted = new Promise<void>((resolve) => {
        onTrailingStarted = resolve;
      });
      const setUserSpy = vi.spyOn(authStorage, "setUser");

      vi.mocked(clearDestructiveSensitiveClientState).mockClear();
      vi.mocked(clearTrailingSensitiveClientState).mockClear();
      vi.mocked(clearTrailingSensitiveClientState).mockImplementationOnce(
        () => {
          onTrailingStarted();
          return pushCleanupPromise;
        }
      );
      vi.useFakeTimers();

      try {
        await act(async () => {
          screen.getByRole("button", { name: /logout/i }).click();
          await trailingStarted;
        });

        expect(screen.getByTestId("userEmail")).toHaveTextContent("none");

        await act(async () => {
          await vi.advanceTimersByTimeAsync(5_000);
        });

        vi.useRealTimers();
        await act(async () => {
          screen.getByRole("button", { name: /login next user/i }).click();
        });

        await waitFor(() => {
          expect(screen.getByTestId("userEmail")).toHaveTextContent(
            "next@secpal.dev"
          );
        });

        expect(setUserSpy).toHaveBeenCalledTimes(1);

        const cleanupCallOrder = vi.mocked(clearDestructiveSensitiveClientState)
          .mock.invocationCallOrder[0]!;
        const setUserCallOrder = setUserSpy.mock.invocationCallOrder[0]!;

        expect(clearDestructiveSensitiveClientState).toHaveBeenCalledTimes(1);
        expect(cleanupCallOrder).toBeLessThan(setUserCallOrder);
      } finally {
        vi.useRealTimers();
        setUserSpy.mockRestore();
      }
    });
  });

  describe("cross-tab storage event error path", () => {
    beforeEach(() => {
      mockNativeSnapshotTransport();
    });
    afterEach(() => {
      if (vi.isMockFunction(transport.getAuthTransport)) {
        vi.mocked(transport.getAuthTransport).mockRestore();
      }
    });

    it("adopts a committed vault without restarting auth on interim events", async () => {
      const user = {
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      };
      await seedStoredUser(user);
      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );
      await waitFor(() =>
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true")
      );
      const committed = localStorage.getItem(AUTH_VAULT_STORAGE_KEY);
      if (!committed) throw new Error("Expected an authenticated vault");
      const pending = JSON.stringify({
        ...JSON.parse(committed),
        initialization: "pending",
      });
      const getUser = vi.spyOn(authStorage, "getUser");
      vi.mocked(isOnline).mockReturnValue(true);
      const dispatchVault = (newValue: string | null, oldValue = committed) =>
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: AUTH_VAULT_STORAGE_KEY,
            oldValue,
            newValue,
            storageArea: localStorage,
          })
        );

      try {
        await act(async () => {
          localStorage.setItem(AUTH_VAULT_STORAGE_KEY, pending);
          dispatchVault(pending);
        });
        expect(getUser).not.toHaveBeenCalled();

        await act(async () => {
          localStorage.setItem(AUTH_VAULT_STORAGE_KEY, committed);
          dispatchVault(null);
          dispatchVault(pending);
        });
        expect(getUser).not.toHaveBeenCalled();
        expect(getCurrentUser).not.toHaveBeenCalled();

        await act(async () => {
          dispatchVault(committed);
          await getUser.mock.results[0]?.value;
        });
        expect(getUser).toHaveBeenCalledTimes(1);
        expect(getCurrentUser).not.toHaveBeenCalled();
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
      } finally {
        getUser.mockRestore();
      }
    });

    it("hides the previous account while a different account publishes its vault", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      });
      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );
      await waitFor(() =>
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true")
      );
      const previous = localStorage.getItem(AUTH_VAULT_STORAGE_KEY);
      if (!previous) throw new Error("Expected an authenticated vault");
      const pending = JSON.stringify({
        ...JSON.parse(previous),
        subjectHash: "different-account",
        initialization: "pending",
      });

      await act(async () => {
        localStorage.setItem(AUTH_VAULT_STORAGE_KEY, pending);
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: AUTH_VAULT_STORAGE_KEY,
            oldValue: previous,
            newValue: pending,
            storageArea: localStorage,
          })
        );
      });

      expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
      expect(screen.getByTestId("isLoading")).toHaveTextContent("true");
      expect(localStorage.getItem(AUTH_VAULT_STORAGE_KEY)).toBe(pending);
      expect(getCurrentUser).not.toHaveBeenCalled();
    });

    it("keeps a new shared vault while an earlier tab still remembers a logout", async () => {
      await authStorage.clear();
      const clear = vi.spyOn(authStorage, "clear");
      const getUser = vi.spyOn(authStorage, "getUser");

      try {
        render(
          <AuthProvider>
            <PermissionTestComponent permission="employees.read" />
          </AuthProvider>
        );
        await waitFor(() =>
          expect(screen.getByTestId("isLoading")).toHaveTextContent("false")
        );
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
        expect(clear).not.toHaveBeenCalled();

        // A different tab signs in before this tab receives a barrier removal
        // notification. Publish the new vault and dispatch its first event.
        await seedStoredUser({
          id: 1,
          name: "Test User",
          email: "test@secpal.dev",
          permissions: ["employees.read"],
        });
        const vault = localStorage.getItem(AUTH_VAULT_STORAGE_KEY);
        expect(vault).not.toBeNull();
        expect(authStorage.hasLogoutBarrier()).toBe(false);
        getUser.mockClear();
        vi.mocked(syncOfflineSessionAccess).mockClear();

        await act(async () => {
          window.dispatchEvent(
            new StorageEvent("storage", {
              key: AUTH_VAULT_STORAGE_KEY,
              newValue: vault,
              storageArea: localStorage,
            })
          );
          await getUser.mock.results[0]?.value;
        });

        expect(getUser).toHaveBeenCalled();
        expect(clear).not.toHaveBeenCalled();
        expect(localStorage.getItem(AUTH_VAULT_STORAGE_KEY)).toBe(vault);
        expect(syncOfflineSessionAccess).not.toHaveBeenCalledWith(false, {
          redirectOpenClients: false,
        });
      } finally {
        clear.mockRestore();
        getUser.mockRestore();
      }
    });

    it("ignores a queued logout event after the shared barrier was retired", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      });
      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );
      await waitFor(() =>
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true")
      );
      const vault = localStorage.getItem(AUTH_VAULT_STORAGE_KEY);

      localStorage.setItem("auth_logout_barrier", "old-logout");
      localStorage.setItem("auth_logout_cleanup:old-logout", "retired");
      const current = authLifecycle.current();
      await act(async () => {
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: "auth_logout_barrier",
            newValue: "old-logout",
            storageArea: localStorage,
          })
        );
      });

      expect(authLifecycle.owns(current)).toBe(true);
      expect(localStorage.getItem(AUTH_VAULT_STORAGE_KEY)).toBe(vault);
      expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
    });

    it("clears auth state when getUser throws during cross-tab storage event", async () => {
      const VaultStatusComponent = () => {
        const auth = useAuth();
        return (
          <span data-testid="isVaultLocked">
            {auth.isVaultLocked ? "true" : "false"}
          </span>
        );
      };

      vi.spyOn(authStorage, "getUser").mockRejectedValueOnce(
        new Error("Simulated decrypt failure")
      );

      render(
        <AuthProvider>
          <VaultStatusComponent />
        </AuthProvider>
      );

      await act(async () => {
        const storageEvent = new Event("storage");
        Object.defineProperties(storageEvent, {
          key: { value: AUTH_VAULT_STORAGE_KEY },
          newValue: { value: "corrupted-data" },
          storageArea: { value: localStorage },
        });
        window.dispatchEvent(storageEvent);
        await new Promise((r) => setTimeout(r, 0));
      });

      await waitFor(() => {
        expect(screen.getByTestId("isVaultLocked")).toHaveTextContent("false");
      });
    });
  });

  describe("prefetch cache isolation across session teardown", () => {
    beforeEach(() => {
      mockNativeSnapshotTransport();
    });
    afterEach(() => {
      if (vi.isMockFunction(transport.getAuthTransport)) {
        vi.mocked(transport.getAuthTransport).mockRestore();
      }
    });

    function LogoutButton() {
      const { logout } = useAuth();
      return (
        <button type="button" onClick={() => void logout()}>
          logout
        </button>
      );
    }

    it("clears the prefetch cache on explicit logout", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      });

      render(
        <AuthProvider>
          <LogoutButton />
        </AuthProvider>
      );

      const logoutButton = await screen.findByRole("button", {
        name: /logout/i,
      });

      await act(async () => {
        logoutButton.click();
        await new Promise((r) => setTimeout(r, 0));
      });

      await waitFor(() => {
        expect(resetPrefetchCache).toHaveBeenCalled();
      });
    });

    it("clears the prefetch cache when session:expired tears down the session", async () => {
      const storedUser = {
        id: "1",
        name: "Test User",
        email: "test@secpal.dev",
        emailVerified: false,
        permissions: ["employees.read"],
      };
      await seedStoredUser(storedUser);

      // This test verifies the session-expiry lifecycle, not encrypted-vault
      // bootstrap timing. Resolve the stored session directly so the event
      // handler is registered against a known authenticated state.
      const getUserSpy = vi
        .spyOn(authStorage, "getUser")
        .mockResolvedValueOnce(storedUser);

      try {
        render(
          <AuthProvider>
            <PermissionTestComponent permission="employees.read" />
          </AuthProvider>
        );

        await waitFor(() => {
          expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
        });

        await waitFor(() => {
          expect(sessionEventHandlers.get("session:expired")).toHaveLength(1);
        });

        vi.mocked(resetPrefetchCache).mockClear();

        await act(async () => {
          const handlers = sessionEventHandlers.get("session:expired") ?? [];
          handlers.forEach((handler) => handler());
          await new Promise((r) => setTimeout(r, 0));
        });

        await waitFor(() => {
          expect(screen.getByTestId("hasPermission")).toHaveTextContent(
            "false"
          );
          expect(resetPrefetchCache).toHaveBeenCalled();
        });
      } finally {
        getUserSpy.mockRestore();
      }
    });

    it("tears down native logout events without service-worker client redirects", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
      });

      vi.mocked(resetPrefetchCache).mockClear();
      vi.mocked(syncOfflineSessionAccess).mockClear();

      await act(async () => {
        window.dispatchEvent(new Event(NATIVE_AUTH_LOGOUT_EVENT_NAME));
        await new Promise((r) => setTimeout(r, 0));
      });

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
      });

      expect(resetPrefetchCache).toHaveBeenCalled();
      expect(syncOfflineSessionAccess).toHaveBeenCalledWith(false, {
        redirectOpenClients: false,
      });
      expect(syncOfflineSessionAccess).not.toHaveBeenCalledWith(false, {
        redirectOpenClients: true,
      });
    });

    it("updates auth state for native logout even when storage cleanup throws synchronously", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
      });

      const storageError = new Error("storage unavailable");
      const clearStorageSpy = vi
        .spyOn(authStorage, "clear")
        .mockImplementationOnce(() => {
          throw storageError;
        });
      const consoleWarnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);

      try {
        await act(async () => {
          window.dispatchEvent(new Event(NATIVE_AUTH_LOGOUT_EVENT_NAME));
          await new Promise((r) => setTimeout(r, 0));
        });

        await waitFor(() => {
          expect(screen.getByTestId("hasPermission")).toHaveTextContent(
            "false"
          );
        });

        expect(clearStorageSpy).toHaveBeenCalled();
        expect(syncOfflineSessionAccess).toHaveBeenCalledWith(false, {
          redirectOpenClients: false,
        });
      } finally {
        clearStorageSpy.mockRestore();
        consoleWarnSpy.mockRestore();
      }
    });

    it("clears the prefetch cache when cross-tab storage removal falls back to logout", async () => {
      await seedStoredUser({
        id: 1,
        name: "Test User",
        email: "test@secpal.dev",
        permissions: ["employees.read"],
      });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("true");
      });

      vi.mocked(resetPrefetchCache).mockClear();

      await act(async () => {
        localStorage.removeItem("auth_user");
        localStorage.removeItem(AUTH_VAULT_STORAGE_KEY);

        const storageEvent = new Event("storage");
        Object.defineProperties(storageEvent, {
          key: { value: AUTH_VAULT_STORAGE_KEY },
          newValue: { value: null },
          storageArea: { value: localStorage },
        });
        window.dispatchEvent(storageEvent);
        await new Promise((r) => setTimeout(r, 0));
      });

      await waitFor(() => {
        expect(screen.getByTestId("hasPermission")).toHaveTextContent("false");
      });

      await waitFor(() => expect(resetPrefetchCache).toHaveBeenCalled());
    });

    it("does not clear the prefetch cache when browser-session bootstrap revalidation finds no session without a storage mismatch", async () => {
      vi.mocked(transport.getAuthTransport).mockRestore();
      vi.mocked(isOnline).mockReturnValue(true);
      vi.mocked(getCurrentUser).mockRejectedValueOnce({ status: 401 });

      render(
        <AuthProvider>
          <PermissionTestComponent permission="employees.read" />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(getCurrentUser).toHaveBeenCalled();
      });

      expect(resetPrefetchCache).not.toHaveBeenCalled();
    });
  });

  describe("pageshow vault lock detection", () => {
    it("sets vault locked state when vault is locked on persisted page restore", async () => {
      const user = {
        id: "1",
        name: "Test User",
        email: "test@secpal.dev",
        emailVerified: false,
      };
      await authStorage.setUser(user);
      authStorage.lockVault();

      const VaultStatusComponent = () => {
        const auth = useAuth();
        return (
          <span data-testid="isVaultLocked">
            {auth.isVaultLocked ? "true" : "false"}
          </span>
        );
      };

      render(
        <AuthProvider>
          <VaultStatusComponent />
        </AuthProvider>
      );

      await act(async () => {
        window.dispatchEvent(
          Object.assign(new Event("pageshow"), { persisted: true })
        );
        await new Promise((r) => setTimeout(r, 0));
      });

      await waitFor(() => {
        expect(screen.getByTestId("isVaultLocked")).toHaveTextContent("true");
      });
    });
  });
});
const mockClearSensitiveClientState = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined)
);
const mockClearBrowserPushClientState = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined)
);
