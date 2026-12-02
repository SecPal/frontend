// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import App from "./App";
import type { User } from "./contexts/auth-context";
import * as authTransport from "./services/authTransport";
import { AuthApiError } from "./services/authApi";
import { sanitizePersistedAuthUser } from "./services/authState";
import { authStorage, type AuthStorage } from "./services/storage";
import { db } from "./lib/db";
import { createRecoverableLazyModuleError } from "./lib/lazyModuleErrors";
import * as uiAuthorizationApi from "./services/uiAuthorizationApi";
import {
  authorizationContext,
  membershipAuthorization,
  selectedMembershipContext,
  testResourceId,
} from "./testUtils/membershipUiAuthorizationFixture";

vi.mock("./services/uiAuthorizationApi");

const ROUTE_NAVIGATION_TIMEOUT_MS = 20_000;

const {
  mockGetCurrentUser,
  mockFetchCsrfToken,
  mockAuthStorage,
  resetMockAuthStorage,
  mockLoadAuthenticatedAppModule,
  mockUpdatePrompt,
} = vi.hoisted(() => {
  let storedUser: User | null = null;
  let vaultPresent = false;
  let vaultLocked = false;
  let logoutBarrier = false;
  let userRevalidationOwnerToken: string | null = null;
  let nextUserRevalidationOwner = 0;

  return {
    mockGetCurrentUser: vi.fn(),
    mockFetchCsrfToken: vi.fn(),
    mockLoadAuthenticatedAppModule: vi.fn(() => import("./AuthenticatedApp")),
    mockUpdatePrompt: vi.fn(() => <div data-testid="update-prompt" />),
    resetMockAuthStorage: () => {
      storedUser = null;
      vaultPresent = false;
      vaultLocked = false;
      logoutBarrier = false;
      userRevalidationOwnerToken = null;
    },
    mockAuthStorage: {
      hasStoredUser: vi.fn(
        () =>
          !logoutBarrier &&
          !vaultLocked &&
          userRevalidationOwnerToken === null &&
          (vaultPresent || storedUser !== null)
      ),
      getUserRevalidationOwnerToken: vi.fn(() => userRevalidationOwnerToken),
      requireUserRevalidation: vi.fn(() => {
        nextUserRevalidationOwner += 1;
        userRevalidationOwnerToken = `test-user-revalidation-${nextUserRevalidationOwner}`;
        return userRevalidationOwnerToken;
      }),
      completeUserRevalidation: vi.fn((ownerToken: string | null) => {
        if (ownerToken === userRevalidationOwnerToken) {
          userRevalidationOwnerToken = null;
        }
      }),
      hasVaultLock: vi.fn(() => vaultLocked),
      getUser: vi.fn(async () => {
        if (
          logoutBarrier ||
          vaultLocked ||
          userRevalidationOwnerToken !== null
        ) {
          return null;
        }

        return storedUser;
      }),
      setUser: vi.fn(async (user: User) => {
        storedUser = user;
        vaultPresent = true;
        vaultLocked = false;
        logoutBarrier = false;
        return { status: "persisted" as const };
      }),
      lockVault: vi.fn(() => {
        vaultLocked = true;
        logoutBarrier = false;
      }),
      unlockVault: vi.fn(async () => {
        if (userRevalidationOwnerToken !== null) {
          return { status: "unavailable" as const };
        }

        if (storedUser === null) {
          return { status: "empty" as const };
        }

        vaultLocked = false;
        return { status: "unlocked" as const, user: storedUser };
      }),
      clear: vi.fn(async (options?: Parameters<AuthStorage["clear"]>[0]) => {
        storedUser = null;
        vaultPresent = false;
        vaultLocked = false;
        logoutBarrier = true;
        userRevalidationOwnerToken = null;
        const { authStorage: realStorage } =
          await vi.importActual<typeof import("./services/storage")>(
            "./services/storage"
          );
        await realStorage.clear(options);
      }),
      hasLogoutBarrier: vi.fn(() => logoutBarrier),
    } satisfies AuthStorage,
  };
});

vi.mock("./services/authApi", async () => {
  const actual = await vi.importActual("./services/authApi");
  return {
    ...actual,
    getCurrentUser: mockGetCurrentUser,
    getMembershipContext: vi.fn().mockResolvedValue({
      preference: "ask",
      memberships: [
        {
          membership_id: "0193c0c4-9c00-7000-8000-000000000001",
          tenant_name: "Synthetic tenant",
          status: "active",
          selected: true,
        },
      ],
    }),
  };
});

vi.mock("./services/csrf", async () => {
  const actual = await vi.importActual("./services/csrf");
  return {
    ...actual,
    fetchCsrfToken: mockFetchCsrfToken,
  };
});

vi.mock("./services/storage", () => ({
  authStorage: mockAuthStorage,
}));

vi.mock("./lib/lazyAppModules", async () => {
  const actual = await vi.importActual("./lib/lazyAppModules");
  return {
    ...actual,
    loadAuthenticatedAppModule: mockLoadAuthenticatedAppModule,
  };
});

vi.mock("./components/UpdatePrompt", () => ({
  UpdatePrompt: mockUpdatePrompt,
}));

vi.mock("./platform/appSurface", async () => {
  const actual = await vi.importActual<typeof import("./platform/appSurface")>(
    "./platform/appSurface"
  );

  return {
    ...actual,
    isAndroidMockSurface: false,
  };
});

// Block all real network requests: lazy-loaded page components call their
// data APIs on mount, and those pending fetch Promises accumulate in the
// Node.js event loop, stalling the microtask queue and pushing the auth
// bootstrap past BOOTSTRAP_REVALIDATION_TIMEOUT_MS. Failing immediately
// prevents that backlog without affecting the auth behaviour under test.
// Using spyOn (not stubGlobal) so it is not undone by unstubGlobals: true
// between tests.
const fetchSpy = vi
  .spyOn(globalThis, "fetch")
  .mockRejectedValue(new TypeError("fetch is not available in App.test.tsx"));

function createAndroidRuntimeBootstrapBridge({
  configured = false,
  getRuntimeBootstrap = vi.fn().mockResolvedValue(
    configured
      ? {
          configured: true,
          bootstrap: {
            instanceDisplayName: "SecPal Demo",
            apiOrigin: "https://api.secpal.dev",
            rawApiBaseUrl: "https://api.secpal.dev/v1",
            minimumSupportedAppVersion: "1.4.0",
            minimumSupportedAppBuild: 10400,
            androidPush: {
              provider: "fcm",
              metadataRevision: 3,
              publicClientMetadata: {
                apiKey: "public-client-api-key-demo-1234567890",
                projectId: "secpal-demo-push",
                applicationId: "1:1234567890:android:abcdef1234567890",
                senderId: "1234567890",
              },
            },
            features: {
              passwordLoginEnabled: true,
              passkeyLoginEnabled: true,
            },
          },
        }
      : { configured: false }
  ),
  getRuntimeInfo = vi.fn().mockResolvedValue({
    clientPlatform: "android",
    appVersion: "1.4.0",
    appBuild: 10400,
  }),
  login = vi.fn(),
  getCurrentUser = vi.fn().mockRejectedValue(
    Object.assign(new Error("No stored native token."), {
      code: "NO_STORED_TOKEN",
    })
  ),
  setRuntimeBootstrap = vi.fn().mockResolvedValue(undefined),
  clearRuntimeBootstrap = vi.fn().mockResolvedValue(undefined),
  logout = vi.fn().mockResolvedValue(undefined),
}: {
  configured?: boolean;
  getRuntimeBootstrap?: ReturnType<typeof vi.fn>;
  getRuntimeInfo?: ReturnType<typeof vi.fn>;
  login?: ReturnType<typeof vi.fn>;
  getCurrentUser?: ReturnType<typeof vi.fn>;
  setRuntimeBootstrap?: ReturnType<typeof vi.fn>;
  clearRuntimeBootstrap?: ReturnType<typeof vi.fn>;
  logout?: ReturnType<typeof vi.fn>;
} = {}) {
  const bridge = {
    login,
    getCurrentUser,
    getRuntimeBootstrap,
    getRuntimeInfo,
    setRuntimeBootstrap,
    clearRuntimeBootstrap,
    logout,
  };

  (
    globalThis as typeof globalThis & {
      SecPalNativeAuthBridge?: typeof bridge;
    }
  ).SecPalNativeAuthBridge = bridge;

  return bridge;
}

async function selectDiscoveryLanguage(
  user: ReturnType<typeof userEvent.setup>,
  language: "English" | "Deutsch"
) {
  await user.click(await screen.findByLabelText(/select language/i));
  await user.click(await screen.findByRole("option", { name: language }));
}

function createBootstrapResponse(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      client_platform: "android",
      api_base_url: "https://api.secpal.dev/v1",
      instance: {
        display_name: "SecPal Demo",
      },
      compatibility: {
        bootstrap_version: "v1",
        schema_version: 4,
        minimum_supported_app_version: "1.4.0",
        minimum_supported_app_build: 10400,
      },
      features: {
        password_login: true,
        passkey_login: true,
        notification_channels: {
          android_fcm: true,
          web_push: false,
        },
      },
      notification_channels: {
        android_fcm: {
          channel: "android_fcm",
          metadata_revision: 3,
          public_runtime_metadata: {
            api_key: "public-client-api-key-demo-1234567890",
            project_id: "secpal-demo-push",
            application_id: "1:1234567890:android:abcdef1234567890",
            sender_id: "1234567890",
          },
        },
      },
      ...overrides,
    },
  };
}

function setXsrfCookie(token = "test-xsrf-token"): void {
  document.cookie = `XSRF-TOKEN=${encodeURIComponent(token)}; path=/; SameSite=Lax`;
}

function clearXsrfCookie(): void {
  document.cookie =
    "XSRF-TOKEN=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
}

// Helper to render with I18n and wait for async updates
async function renderWithI18n(component: React.ReactElement) {
  let result!: ReturnType<typeof render>;

  await act(async () => {
    result = render(<I18nProvider i18n={i18n}>{component}</I18nProvider>);
    // Wait for microtasks queued during initial render/effects to settle.
    await Promise.resolve();
  });

  return result;
}

async function confirmRuntimeInstanceSwitch(
  user: ReturnType<typeof userEvent.setup>
) {
  await user.click(
    await screen.findByRole("button", { name: /switch instance/i })
  );
  await user.click(
    await screen.findByRole("button", { name: /switch instance/i })
  );
}

async function waitForPathname(pathname: string) {
  await waitFor(
    () => {
      expect(window.location.pathname).toBe(pathname);
    },
    { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
  );
}

async function seedPersistedAuthUser(
  user: Record<string, unknown>,
  native = false
) {
  const persistedUser = sanitizePersistedAuthUser(user);

  if (!persistedUser) {
    throw new Error("Failed to seed persisted auth user for test");
  }

  // These fixtures exercise native onboarding or deliberately include
  // identity data that must not confer workspace authority.
  if (
    native ||
    [
      "roles",
      "permissions",
      "employee",
      "employeeStatus",
      "hasOrganizationalScopes",
      "hasCustomerAccess",
      "hasSiteAccess",
    ].some((attribute) => attribute in user)
  ) {
    const browser = authTransport.getAuthTransport();
    vi.spyOn(authTransport, "getAuthTransport").mockReturnValue({
      ...browser,
      kind: "native-bridge",
      membership: {
        getContext: async () =>
          selectedMembershipContext(user.employee ? testResourceId : undefined),
        select: vi.fn(),
      },
      isNetworkAvailable: async () => false,
    });
  }

  setXsrfCookie();
  await authStorage.setUser(persistedUser);
  mockGetCurrentUser.mockResolvedValue(persistedUser);

  return persistedUser;
}

function createDeferredPromise<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

describe("App", () => {
  // Pre-load all lazily-imported route modules once before any test runs.
  // Without this, each test that renders a route with a lazy component creates
  // a pending Suspense thenable. Over 19+ tests these accumulate in the
  // microtask queue and can delay the auth-bootstrap Promise resolution past
  // BOOTSTRAP_REVALIDATION_TIMEOUT_MS, causing redirect tests to time out.
  beforeAll(async () => {
    await Promise.all([
      import("./pages/Settings/SettingsPage"),
      import("./pages/Profile/ProfilePage"),
      import("./pages/Employees/EmployeeList"),
      import("./pages/Employees/EmployeeDetail"),
      import("./pages/Employees/EmployeeCreate"),
      import("./pages/Employees/EmployeeEdit"),
      import("./pages/Employees/EmployeeContactsEdit"),
      import("./pages/Onboarding/OnboardingWizard"),
      import("./pages/Identity/InvitationIssuePage"),
      import("./pages/Identity/EmailChangePage"),
      import("./pages/Organization/OrganizationPage"),
      import("./pages/Customers/CustomersPage"),
      import("./pages/Customers/CustomerCreate"),
      import("./pages/Customers/CustomerDetail"),
      import("./pages/Customers/CustomerEdit"),
      import("./pages/Sites/SitesPage"),
      import("./pages/Sites/SiteCreate"),
      import("./pages/Sites/SiteDetail"),
      import("./pages/Sites/SiteEdit"),
      import("./pages/ActivityLog/ActivityLogList"),
    ]);
  });

  beforeEach(async () => {
    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValue(null);
    vi.mocked(uiAuthorizationApi.getResourceUiAuthorization).mockResolvedValue(
      null
    );
    if (vi.isMockFunction(authTransport.getAuthTransport)) {
      vi.mocked(authTransport.getAuthTransport).mockRestore();
    }
    vi.clearAllMocks();
    resetMockAuthStorage();
    localStorage.clear();
    sessionStorage.clear();
    delete (globalThis as { SecPalNativeAuthBridge?: unknown })
      .SecPalNativeAuthBridge;
    clearXsrfCookie();
    setXsrfCookie();
    window.history.replaceState({}, "", "/login");
    i18n.load("en", {});
    i18n.activate("en");
    fetchSpy.mockRejectedValue(
      new TypeError("fetch is not available in App.test.tsx")
    );
    mockFetchCsrfToken.mockResolvedValue(undefined);
    mockLoadAuthenticatedAppModule.mockReset();
    mockLoadAuthenticatedAppModule.mockImplementation(
      () => import("./AuthenticatedApp")
    );
    mockGetCurrentUser.mockRejectedValue(
      Object.assign(new Error("No mock auth user available for bootstrap"), {
        code: "HTTP_401",
      })
    );
  });

  it("renders login page when not authenticated", async () => {
    await renderWithI18n(<App />);
    expect(
      screen.getByRole("heading", { name: /SecPal/i })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  });

  it("shows Android runtime discovery before login when no runtime bootstrap is configured", async () => {
    createAndroidRuntimeBootstrapBridge({ configured: false });

    await renderWithI18n(<App />);

    expect(
      await screen.findByLabelText(/instance url|instanz-url/i)
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/instance url/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/language/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /legal/i })).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "Powered by SecPal – A guard's best friend",
      })
    ).toBeInTheDocument();
    expect(
      document.getElementById("secpal-instance-discovery-locale")
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: /continue to login/i })
    ).toBeDisabled();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
  });

  it("keeps the public source route reachable before Android runtime discovery is configured", async () => {
    window.history.replaceState({}, "", "/source");
    createAndroidRuntimeBootstrapBridge({ configured: false });
    clearXsrfCookie();

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /agpl v3\+/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /enter your instance url/i })
    ).not.toBeInTheDocument();
  });

  it.each([false, true])(
    "directs a mailbox link to the browser with Android configured=%s",
    async (configured) => {
      const id = "019d30f1-767e-7210-bc31-2b8c1985bb61";
      clearXsrfCookie();
      createAndroidRuntimeBootstrapBridge({ configured });
      window.history.replaceState(
        {},
        "",
        `/reset-password#operationId=${id}&token=synthetic-native-mailbox-proof`
      );

      await renderWithI18n(<App />);

      expect(
        await screen.findByText("Open this account link in your browser.")
      ).toBeVisible();
      expect(window.location.hash).toBe("");
      expect(
        screen.queryByLabelText("New password", { exact: true })
      ).toBeNull();
      expect(screen.queryByLabelText(/instance url/i)).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  );

  it("scrubs mailbox proof before any request and keeps it only in the active flow", async () => {
    clearXsrfCookie();
    const id = "019d30f1-767e-7210-bc31-2b8c1985bb61";
    const token = "synthetic-fragment-proof";
    window.history.replaceState(
      {},
      "",
      `/verify-email#operationId=${id}&token=${token}`
    );
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await renderWithI18n(<App />);
    expect(window.location.hash).toBe("");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(window.history.state)).not.toContain(token);
    expect(document.body.textContent).not.toContain(token);
    expect(JSON.stringify(localStorage)).not.toContain(token);
    expect(JSON.stringify(sessionStorage)).not.toContain(token);

    await userEvent.click(
      screen.getByRole("button", { name: "Confirm email address" })
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "The request has been completed."
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining(`/v1/auth/email/verifications/${id}/consume`),
      expect.objectContaining({
        body: JSON.stringify({ token }),
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        redirect: "error",
      })
    );
  });

  it.each(["browser", "unconfigured native runtime"])(
    "keeps invitation proofs out of the legal source return state in %s",
    async (runtime) => {
      clearXsrfCookie();
      if (runtime === "unconfigured native runtime") {
        createAndroidRuntimeBootstrapBridge({ configured: false });
      }
      const id = "019d30f1-767e-7210-bc31-2b8c1985bb61";
      const token = "synthetic-legal-navigation-verifier";
      window.history.replaceState(
        {},
        "",
        `/invitations/accept?synthetic-query=do-not-retain#operationId=${id}&token=${token}`
      );
      await renderWithI18n(<App />);
      expect(window.location.hash).toBe("");
      expect(window.location.search).toBe("");

      await userEvent.click(
        await screen.findByRole("button", { name: "Legal" })
      );
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Source Code" })
      );
      expect(
        await screen.findByRole("heading", { name: "AGPL v3+" })
      ).toBeVisible();
      expect(JSON.stringify(window.history.state)).not.toContain(token);
      expect(JSON.stringify(window.history.state)).not.toContain(id);
      expect(JSON.stringify(window.history.state)).not.toContain(
        "synthetic-query"
      );
    }
  );

  it("rejects query-string proofs and replaces the visible URL", async () => {
    clearXsrfCookie();
    window.history.replaceState(
      {},
      "",
      "/invitations/accept?operationId=019d30f1-767e-7210-bc31-2b8c1985bb61&token=synthetic-query"
    );
    await renderWithI18n(<App />);
    expect(window.location.search).toBe("");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This operation is unavailable."
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses a fresh proof when another link opens the same browser document", async () => {
    clearXsrfCookie();
    const id = "019d30f1-767e-7210-bc31-2b8c1985bb61";
    window.history.replaceState(
      {},
      "",
      `/verify-email#operationId=${id}&token=stale`
    );
    fetchSpy
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await renderWithI18n(<App />);
    await userEvent.click(
      screen.getByRole("button", { name: "Confirm email address" })
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This operation is unavailable."
    );

    act(() => {
      window.history.pushState(
        null,
        "",
        `/verify-email#operationId=${id}&token=fresh`
      );
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe("");
    await userEvent.click(
      await screen.findByRole("button", { name: "Confirm email address" })
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "The request has been completed."
    );
    expect(fetchSpy).toHaveBeenLastCalledWith(
      expect.stringContaining(`/${id}/consume`),
      expect.objectContaining({ body: JSON.stringify({ token: "fresh" }) })
    );
  });

  it("discards a newer proof when traversing back to a scrubbed history entry", async () => {
    clearXsrfCookie();
    const id = "019d30f1-767e-7210-bc31-2b8c1985bb61";
    window.history.replaceState(
      null,
      "",
      `/verify-email#operationId=${id}&token=first`
    );
    await renderWithI18n(<App />);
    act(() => {
      window.history.pushState(
        null,
        "",
        `/verify-email#operationId=${id}&token=second`
      );
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe("");
    expect(
      await screen.findByRole("button", { name: "Confirm email address" })
    ).toBeVisible();

    act(() => window.history.back());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This operation is unavailable."
    );
    expect(
      screen.queryByRole("button", { name: "Confirm email address" })
    ).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("discards a proof when the browser restores the document from its back-forward cache", async () => {
    clearXsrfCookie();
    const id = "019d30f1-767e-7210-bc31-2b8c1985bb61";
    window.history.replaceState(
      null,
      "",
      `/verify-email#operationId=${id}&token=synthetic-cached-verifier`
    );
    await renderWithI18n(<App />);
    expect(
      screen.getByRole("button", { name: "Confirm email address" })
    ).toBeVisible();

    act(() =>
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true })
      )
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This operation is unavailable."
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("requires Android runtime discovery when the native bootstrap read fails", async () => {
    createAndroidRuntimeBootstrapBridge({
      getRuntimeBootstrap: vi
        .fn()
        .mockRejectedValue(new Error("Runtime bootstrap is unreadable")),
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /enter your instance url/i })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
  });

  it("stops runtime discovery after unmounting during logout cleanup", async () => {
    const deleteDeferred = createDeferredPromise<void>();
    const deleteSpy = vi
      .spyOn(db, "transaction")
      .mockImplementationOnce(
        () => deleteDeferred.promise as ReturnType<typeof db.transaction>
      );
    const consoleError = vi.spyOn(console, "error");
    createAndroidRuntimeBootstrapBridge({
      getRuntimeBootstrap: vi
        .fn()
        .mockRejectedValue(new Error("Runtime bootstrap is unreadable")),
    });

    try {
      const { unmount } = await renderWithI18n(<App />);

      await waitFor(() => {
        expect(deleteSpy).toHaveBeenCalledTimes(1);
      });

      unmount();
      deleteDeferred.resolve();
      await act(async () => {
        await Promise.resolve();
      });

      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      deleteDeferred.resolve();
      deleteSpy.mockRestore();
      consoleError.mockRestore();
    }
  });

  it("requires Android runtime discovery when bootstrap state is unavailable for an Android runtime", async () => {
    createAndroidRuntimeBootstrapBridge({
      getRuntimeBootstrap: vi.fn().mockResolvedValue(null),
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /enter your instance url/i })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
  });

  it("clears stale authenticated state before Android runtime discovery starts", async () => {
    const deleteDeferred = createDeferredPromise<void>();
    const deleteSpy = vi
      .spyOn(db, "transaction")
      .mockImplementationOnce(
        () => deleteDeferred.promise as ReturnType<typeof db.transaction>
      );
    const consoleWarn = vi.spyOn(console, "warn");
    createAndroidRuntimeBootstrapBridge({ configured: false });
    try {
      await seedPersistedAuthUser({
        id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
        name: "Stale Runtime User",
        email: "stale.runtime.user@secpal.dev",
        emailVerified: true,
      });
      mockAuthStorage.clear.mockClear();

      await renderWithI18n(<App />);

      await waitFor(() => {
        expect(deleteSpy).toHaveBeenCalledTimes(1);
      });
      expect(
        screen.queryByRole("heading", { name: /enter your instance url/i })
      ).not.toBeInTheDocument();

      deleteDeferred.resolve();
      expect(
        await screen.findByRole("heading", {
          name: /enter your instance url/i,
        })
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(mockAuthStorage.clear).toHaveBeenCalled();
        expect(consoleWarn).not.toHaveBeenCalledWith(
          "Failed to reset analytics state during logout:",
          expect.anything()
        );
      });
      expect(mockLoadAuthenticatedAppModule).not.toHaveBeenCalled();
    } finally {
      deleteDeferred.resolve();
      deleteSpy.mockRestore();
      consoleWarn.mockRestore();
    }
  });

  it("shows Android runtime discovery without waiting for trailing browser push cleanup", async () => {
    const serviceWorkerReady = createDeferredPromise<{
      pushManager: {
        getSubscription: ReturnType<typeof vi.fn>;
      };
    }>();
    const serviceWorkerDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      "serviceWorker"
    );
    const capacitorDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "Capacitor"
    );

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: null,
        getRegistration: vi.fn().mockResolvedValue(undefined),
        getRegistrations: vi.fn().mockResolvedValue([]),
        ready: serviceWorkerReady.promise,
      },
    });
    Object.defineProperty(globalThis, "Capacitor", {
      configurable: true,
      value: {
        isNativePlatform: () => true,
      },
    });
    createAndroidRuntimeBootstrapBridge({ configured: false });

    try {
      await renderWithI18n(<App />);

      expect(
        await screen.findByRole(
          "heading",
          { name: /enter your instance url/i },
          { timeout: 1_000 }
        )
      ).toBeInTheDocument();
    } finally {
      serviceWorkerReady.resolve({
        pushManager: {
          getSubscription: vi.fn().mockResolvedValue(null),
        },
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      if (serviceWorkerDescriptor) {
        Object.defineProperty(
          navigator,
          "serviceWorker",
          serviceWorkerDescriptor
        );
      } else {
        delete (navigator as { serviceWorker?: unknown }).serviceWorker;
      }

      if (capacitorDescriptor) {
        Object.defineProperty(globalThis, "Capacitor", capacitorDescriptor);
      } else {
        delete (globalThis as { Capacitor?: unknown }).Capacitor;
      }
    }
  });

  it("switches discovery UI language immediately when the user changes it", async () => {
    const user = userEvent.setup();
    createAndroidRuntimeBootstrapBridge({ configured: false });

    await renderWithI18n(<App />);

    await selectDiscoveryLanguage(user, "Deutsch");

    expect(
      await screen.findByRole("heading", { name: /instanz-url eingeben/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /instanz prüfen/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /weiter zur anmeldung/i })
    ).toBeInTheDocument();
  });

  it("shows Android discovery errors in the selected language", async () => {
    const user = userEvent.setup();
    createAndroidRuntimeBootstrapBridge({ configured: false });
    fetchSpy.mockRejectedValue(new TypeError("Failed to fetch"));

    await renderWithI18n(<App />);

    await selectDiscoveryLanguage(user, "Deutsch");
    await user.type(
      screen.getByLabelText(/instanz-url/i),
      "https://api.secpal.dev"
    );
    await user.click(screen.getByRole("button", { name: /instanz prüfen/i }));

    expect(
      await screen.findByText(
        "Die Instanz konnte nicht erreicht werden. Prüfen Sie die URL mit Ihrer Führungskraft."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Could not reach that instance. Check the URL with your supervisor."
      )
    ).not.toBeInTheDocument();
  });

  it("validates, summarizes, and confirms an Android runtime bootstrap before login", async () => {
    const user = userEvent.setup();
    const bridge = createAndroidRuntimeBootstrapBridge({ configured: false });
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify(createBootstrapResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    await renderWithI18n(<App />);

    await user.type(
      await screen.findByLabelText(/instance url/i),
      "https://api.secpal.dev"
    );
    await selectDiscoveryLanguage(user, "Deutsch");
    await user.click(
      screen.getByRole("button", { name: /check instance|instanz prüfen/i })
    );

    expect(
      await screen.findByRole("heading", { name: /secpal demo/i })
    ).toBeInTheDocument();
    expect(screen.getByText("https://api.secpal.dev")).toBeInTheDocument();

    const request = fetchSpy.mock.calls[0]?.[0] as Request;
    const url = new URL(request.url);
    expect(url.pathname).toBe("/v1/bootstrap");
    expect(url.searchParams.get("client_platform")).toBe("android");
    expect(url.searchParams.get("app_version")).toBe("1.4.0");
    expect(url.searchParams.get("app_build")).toBe("10400");
    expect(request.headers.get("Accept-Language")).toBe("de");

    await user.click(
      screen.getByRole("button", {
        name: /continue to login|weiter zur anmeldung/i,
      })
    );

    await waitFor(() => {
      expect(bridge.setRuntimeBootstrap).toHaveBeenCalledWith({
        instanceDisplayName: "SecPal Demo",
        apiOrigin: "https://api.secpal.dev",
        rawApiBaseUrl: "https://api.secpal.dev/v1",
        minimumSupportedAppVersion: "1.4.0",
        minimumSupportedAppBuild: 10400,
        androidPush: {
          provider: "fcm",
          metadataRevision: 3,
          publicClientMetadata: {
            apiKey: "public-client-api-key-demo-1234567890",
            projectId: "secpal-demo-push",
            applicationId: "1:1234567890:android:abcdef1234567890",
            senderId: "1234567890",
          },
        },
        features: {
          passwordLoginEnabled: true,
          passkeyLoginEnabled: true,
        },
      });
    });
    expect(
      await screen.findByRole("heading", { name: /SecPal/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /mail/i })).toBeInTheDocument();
  });

  it("preserves runtime login feature flags immediately after confirming Android runtime discovery", async () => {
    const user = userEvent.setup();
    createAndroidRuntimeBootstrapBridge({ configured: false });
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify(
          createBootstrapResponse({
            features: {
              password_login: false,
              passkey_login: false,
              notification_channels: {
                android_fcm: false,
                web_push: false,
              },
            },
            notification_channels: undefined,
          })
        ),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );

    await renderWithI18n(<App />);

    await user.type(
      await screen.findByLabelText(/instance url/i),
      "https://api.secpal.dev"
    );
    await user.click(screen.getByRole("button", { name: /check instance/i }));
    await screen.findByRole("heading", { name: /secpal demo/i });

    await user.click(
      screen.getByRole("button", { name: /continue to login/i })
    );

    expect(
      await screen.findByText(/signed in to secpal demo/i)
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /log in/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /sign in with passkey/i })
    ).not.toBeInTheDocument();
  });

  it("keeps runtime discovery open when the native shell cannot apply the bootstrap", async () => {
    const user = userEvent.setup();
    createAndroidRuntimeBootstrapBridge({
      configured: false,
      setRuntimeBootstrap: null as unknown as ReturnType<typeof vi.fn>,
    });
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify(createBootstrapResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    await renderWithI18n(<App />);

    await user.type(
      await screen.findByLabelText(/instance url/i),
      "https://api.secpal.dev"
    );
    await user.click(screen.getByRole("button", { name: /check instance/i }));
    await screen.findByRole("heading", { name: /secpal demo/i });

    await user.click(
      screen.getByRole("button", { name: /continue to login/i })
    );

    expect(
      await screen.findByRole("button", { name: /check instance/i })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /continue to login/i })
    ).toBeEnabled();
    expect(
      screen.getByText(/the selected instance could not be applied/i)
    ).toBeInTheDocument();
  });

  it("shows the configured Android instance summary on the login screen", async () => {
    createAndroidRuntimeBootstrapBridge({ configured: true });
    clearXsrfCookie();

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(/signed in to secpal demo/i)
    ).toBeInTheDocument();
    expect(screen.getByText("https://api.secpal.dev")).toBeInTheDocument();
    expect(document.getElementById("secpal-runtime-switch-instance")).toBe(
      screen.getByRole("button", { name: /switch instance/i })
    );
    expect(
      screen.getByRole("button", { name: /switch instance/i })
    ).toBeEnabled();
    expect(
      screen.queryByRole("heading", { name: /enter your instance url/i })
    ).not.toBeInTheDocument();
  });

  it("preserves runtime login feature flags from the configured Android bootstrap", async () => {
    createAndroidRuntimeBootstrapBridge({
      configured: true,
      getRuntimeBootstrap: vi.fn().mockResolvedValue({
        configured: true,
        bootstrap: {
          instanceDisplayName: "SecPal Demo",
          apiOrigin: "https://api.secpal.dev",
          rawApiBaseUrl: "https://api.secpal.dev/v1",
          minimumSupportedAppVersion: "1.4.0",
          minimumSupportedAppBuild: 10400,
          features: {
            passwordLoginEnabled: false,
            passkeyLoginEnabled: false,
          },
        },
      }),
    });
    clearXsrfCookie();

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(/signed in to secpal demo/i)
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /log in/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /sign in with passkey/i })
    ).not.toBeInTheDocument();
  });

  it("clears configured Android runtime and logged-out local state before returning to discovery", async () => {
    const user = userEvent.setup();
    const bridge = createAndroidRuntimeBootstrapBridge({ configured: true });
    clearXsrfCookie();
    localStorage.setItem("auth_token", "stale-token");
    localStorage.setItem("secpal-notification-preferences", "{}");
    sessionStorage.setItem("tenant:selected", "tenant-1");

    await renderWithI18n(<App />);

    await confirmRuntimeInstanceSwitch(user);

    await waitFor(() => {
      expect(bridge.clearRuntimeBootstrap).toHaveBeenCalled();
    });
    expect(mockAuthStorage.clear).toHaveBeenCalled();
    expect(localStorage.getItem("auth_token")).toBeNull();
    expect(localStorage.getItem("secpal-notification-preferences")).toBeNull();
    expect(sessionStorage.getItem("tenant:selected")).toBeNull();
    expect(
      await screen.findByRole("heading", { name: /enter your instance url/i })
    ).toBeInTheDocument();
    expect(bridge.clearRuntimeBootstrap).toHaveBeenCalledTimes(1);
  });

  it("best-effort revokes the native session before switching Android instances", async () => {
    const user = userEvent.setup();
    const logoutSpy = vi.fn().mockResolvedValue(undefined);
    const bridge = createAndroidRuntimeBootstrapBridge({
      configured: true,
      logout: logoutSpy,
    });
    clearXsrfCookie();

    await renderWithI18n(<App />);

    await confirmRuntimeInstanceSwitch(user);

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
    expect(bridge.clearRuntimeBootstrap).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("heading", { name: /enter your instance url/i })
    ).toBeInTheDocument();
  });

  it("clears configured Android runtime and authenticated state before returning to discovery", async () => {
    const user = userEvent.setup();
    const bridge = createAndroidRuntimeBootstrapBridge({ configured: true });
    localStorage.setItem("auth_token", "stale-token");
    sessionStorage.setItem("tenant:selected", "tenant-1");
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
      name: "Configured User",
      email: "configured.user@secpal.dev",
      emailVerified: true,
    });
    await renderWithI18n(<App />);

    await confirmRuntimeInstanceSwitch(user);

    await waitFor(() => {
      expect(bridge.clearRuntimeBootstrap).toHaveBeenCalled();
    });
    expect(mockAuthStorage.clear).toHaveBeenCalled();
    expect(localStorage.getItem("auth_token")).toBeNull();
    expect(sessionStorage.getItem("tenant:selected")).toBeNull();
    expect(
      await screen.findByRole("heading", {
        name: /enter your instance url/i,
      })
    ).toBeInTheDocument();
    expect(bridge.clearRuntimeBootstrap).toHaveBeenCalledTimes(1);
  });

  it("clears configured Android runtime even when push cleanup observes a registration conflict", async () => {
    const user = userEvent.setup();
    const bridge = createAndroidRuntimeBootstrapBridge({ configured: true });
    clearXsrfCookie();
    const unsubscribe = vi.fn().mockResolvedValue(false);
    const serviceWorkerDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      "serviceWorker"
    );
    const serviceWorkerRegistration = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: "https://app.secpal.dev/stale-registration",
          unsubscribe,
        }),
      },
    };

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(serviceWorkerRegistration),
        ready: Promise.resolve(serviceWorkerRegistration),
      },
    });

    try {
      await renderWithI18n(<App />);

      await confirmRuntimeInstanceSwitch(user);

      await waitFor(() => {
        expect(bridge.clearRuntimeBootstrap).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(unsubscribe).toHaveBeenCalled();
        expect(mockAuthStorage.clear).toHaveBeenCalled();
      });
      expect(
        await screen.findByRole("heading", {
          name: /enter your instance url/i,
        })
      ).toBeInTheDocument();
      expect(bridge.clearRuntimeBootstrap).toHaveBeenCalledTimes(1);
    } finally {
      if (serviceWorkerDescriptor) {
        Object.defineProperty(
          navigator,
          "serviceWorker",
          serviceWorkerDescriptor
        );
      } else {
        delete (navigator as { serviceWorker?: unknown }).serviceWorker;
      }
    }
  });

  it.each([
    {
      name: "validation errors",
      instanceUrl: "http://api.secpal.dev",
      fetchResponse: null,
      message: /secure https instance url/i,
    },
    {
      name: "bootstrap state-invalid errors",
      instanceUrl: "https://api.secpal.dev",
      fetchResponse: new Response(
        JSON.stringify(
          createBootstrapResponse({
            features: {
              password_login: true,
            },
          })
        ),
        { status: 200 }
      ),
      message: /bootstrap response is incomplete/i,
    },
    {
      name: "bootstrap unavailable errors",
      instanceUrl: "https://api.secpal.dev",
      fetchResponse: new TypeError("Failed to fetch"),
      message: /could not reach that instance/i,
    },
    {
      name: "unsupported-client-version responses",
      instanceUrl: "https://api.secpal.dev",
      fetchResponse: new Response(JSON.stringify(createBootstrapResponse()), {
        status: 426,
      }),
      message: /update the android app/i,
    },
  ])(
    "blocks Android runtime confirmation on $name",
    async ({ instanceUrl, fetchResponse, message }) => {
      const user = userEvent.setup();
      const bridge = createAndroidRuntimeBootstrapBridge({ configured: false });

      if (fetchResponse instanceof Error) {
        fetchSpy.mockRejectedValue(fetchResponse);
      } else if (fetchResponse) {
        fetchSpy.mockResolvedValue(fetchResponse);
      }

      await renderWithI18n(<App />);

      await user.type(
        await screen.findByLabelText(/instance url/i),
        instanceUrl
      );
      await user.click(screen.getByRole("button", { name: /check instance/i }));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /continue to login/i })
      ).toBeDisabled();
      expect(bridge.setRuntimeBootstrap).not.toHaveBeenCalled();
    }
  );

  it("renders the public source route without requiring authentication", async () => {
    window.history.replaceState({}, "", "/source");
    clearXsrfCookie();

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /agpl v3\+/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /agpl source offer for the secpal components made available through this service\./i
      )
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        /the project repositories below remain linked as the preferred form for making modifications/i
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/source code and license/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "https://github.com/SecPal/frontend" })
    ).toHaveAttribute("href", "https://github.com/SecPal/frontend");
    expect(
      screen.getByRole("link", { name: "https://github.com/SecPal/api" })
    ).toHaveAttribute("href", "https://github.com/SecPal/api");
    expect(
      screen.getByRole("link", { name: "https://github.com/SecPal/contracts" })
    ).toHaveAttribute("href", "https://github.com/SecPal/contracts");
    expect(
      screen.queryByRole("link", { name: "https://github.com/SecPal/android" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /read the agpl v3 license/i })
    ).toHaveAttribute("href", "https://www.gnu.org/licenses/agpl-3.0.html");
    expect(
      screen.getByRole("link", { name: /back to login/i })
    ).toHaveAttribute("href", "/login");
    expect(mockGetCurrentUser).not.toHaveBeenCalled();
    expect(screen.getByText(/without any warranty/i)).toBeInTheDocument();
  });

  it("renders the source route as an in-app legal page for authenticated users", async () => {
    window.history.replaceState({}, "", "/source");
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
      name: "Legal Reader",
      email: "legal.reader@secpal.dev",
      emailVerified: true,
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /agpl v3\+/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^back$/i })).toHaveAttribute(
      "href",
      "/"
    );
    expect(
      await screen.findByText(
        /the project repositories below remain linked as the preferred form for making modifications/i
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "https://github.com/SecPal/frontend" })
    ).toHaveAttribute("href", "https://github.com/SecPal/frontend");
    expect(
      screen.getByRole("link", { name: "https://github.com/SecPal/api" })
    ).toHaveAttribute("href", "https://github.com/SecPal/api");
    expect(
      screen.getByRole("link", { name: "https://github.com/SecPal/contracts" })
    ).toHaveAttribute("href", "https://github.com/SecPal/contracts");
    expect(
      screen.queryByRole("link", { name: "https://github.com/SecPal/android" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/project license files/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /secpal\/frontend license/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /secpal\/api license/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /secpal\/contracts license/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /secpal\/android license/i })
    ).not.toBeInTheDocument();
  });

  it("keeps the authenticated home surface on canonical theme tokens", async () => {
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
      name: "Home User",
      email: "home.user@secpal.dev",
      emailVerified: true,
    });
    window.history.replaceState({}, "", "/");

    await renderWithI18n(<App />);

    const heading = await screen.findByRole("heading", {
      name: /welcome to secpal/i,
    });
    const copy = screen.getByText(
      (_, element) =>
        element?.tagName === "P" &&
        (element.textContent?.includes("A guard") ?? false)
    );

    expect(heading).toHaveClass("text-foreground");
    expect(copy).toHaveClass("text-muted-foreground");
    expect(heading.className).not.toContain("text-zinc-950");
    expect(copy.className).not.toContain("text-zinc-500");
  });

  it("keeps the authenticated about surface on canonical theme tokens", async () => {
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
      name: "About User",
      email: "about.user@secpal.dev",
      emailVerified: true,
    });
    window.history.replaceState({}, "", "/about");

    await renderWithI18n(<App />);

    const heading = await screen.findByRole("heading", {
      name: /about secpal/i,
    });
    const copy = screen.getByText(
      /operations software for german private security services/i
    );

    expect(heading).toHaveClass("text-foreground");
    expect(copy).toHaveClass("text-muted-foreground");
    expect(heading.className).not.toContain("text-zinc-950");
    expect(copy.className).not.toContain("text-zinc-500");
  });

  it("preserves the authenticated return route when opening source from app content", async () => {
    window.history.replaceState(
      { usr: { sourceReturnTo: "/customers/new?draft=1#notes" } },
      "",
      "/source"
    );
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
      name: "Legal Reader",
      email: "legal.reader@secpal.dev",
      emailVerified: true,
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /agpl v3\+/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^back$/i })).toHaveAttribute(
      "href",
      "/customers/new?draft=1#notes"
    );
  });

  it("rehydrates browser-session auth on source when no local snapshot exists", async () => {
    window.history.replaceState({}, "", "/source");
    mockGetCurrentUser.mockResolvedValueOnce({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
      name: "Recovered Source Reader",
      email: "source.reader@secpal.dev",
      emailVerified: true,
      permissions: [],
      roles: [],
      hasCustomerAccess: false,
      hasSiteAccess: false,
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /agpl v3\+/i })
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(mockGetCurrentUser).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole("link", { name: /^back$/i })).toHaveAttribute(
      "href",
      "/"
    );
  });

  it("renders the public source route with a trailing slash", async () => {
    window.history.replaceState({}, "", "/source/");
    clearXsrfCookie();

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", { name: /agpl v3\+/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/source code and license/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "https://github.com/SecPal/frontend" })
    ).toHaveAttribute("href", "https://github.com/SecPal/frontend");
  });

  it("keeps the update prompt mounted on public login routes", async () => {
    await renderWithI18n(<App />);

    expect(screen.getByTestId("update-prompt")).toBeInTheDocument();
  });

  it.each(["/login/", "/source/", "/invitations/accept/"])(
    "keeps the update prompt mounted on public trailing-slash route %s",
    async (path) => {
      window.history.replaceState({}, "", path);

      if (path.startsWith("/source")) {
        clearXsrfCookie();
      }

      await renderWithI18n(<App />);

      expect(screen.getByTestId("update-prompt")).toBeInTheDocument();
    }
  );

  it.each([
    {
      path: "/onboarding",
      onboardingWorkflowStatus: "changes_requested" as const,
    },
    {
      path: "/onboarding/submitted",
      onboardingWorkflowStatus: "submitted_for_review" as const,
    },
  ])(
    "keeps the update prompt mounted on authenticated onboarding route $path",
    async ({ path, onboardingWorkflowStatus }) => {
      window.history.replaceState({}, "", path);

      await seedPersistedAuthUser({
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "Pre-Contract User",
        email: "new.hire@secpal.dev",
        emailVerified: true,
        employee: {
          id: "employee-1",
          status: "pre_contract",
          onboarding_workflow: {
            status: onboardingWorkflowStatus,
          },
        },
      });

      await renderWithI18n(<App />);

      await waitForPathname(path);

      await screen.findByRole("button", { name: /sign out/i });
      expect(screen.getByTestId("update-prompt")).toBeInTheDocument();
    }
  );

  it("uses a login-shaped bootstrap placeholder on the login route", async () => {
    mockGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise(() => undefined) as ReturnType<typeof mockGetCurrentUser>
    );

    await renderWithI18n(<App />);

    expect(
      screen.getByRole("status", { name: /loading login/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/welcome to secpal/i, { selector: "h1" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: /loading application/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^english$/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeDisabled();
    expect(screen.getByLabelText(/password/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: /^log in$/i })).toBeDisabled();
  });

  it("switches to the interactive login form after a short bootstrap delay", async () => {
    vi.useFakeTimers();
    mockGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise(() => undefined) as ReturnType<typeof mockGetCurrentUser>
    );

    try {
      await renderWithI18n(<App />);

      expect(screen.getByLabelText(/email/i)).toBeDisabled();

      await act(async () => {
        vi.advanceTimersByTime(1_000);
        await Promise.resolve();
      });

      expect(screen.getByLabelText(/email/i)).toBeEnabled();
      expect(screen.getByLabelText(/password/i)).toBeEnabled();
      expect(screen.getByRole("button", { name: /^log in$/i })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the vault unlock action disabled while unlock is still pending", async () => {
    vi.useFakeTimers();
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Locked User",
      email: "locked@secpal.dev",
      emailVerified: true,
    });
    authStorage.lockVault?.();
    mockAuthStorage.unlockVault.mockImplementationOnce(
      () => new Promise(() => undefined)
    );

    try {
      await renderWithI18n(<App />);

      const unlockButton = screen.getByRole("button", { name: /^unlock$/i });

      await act(async () => {
        unlockButton.click();
        await Promise.resolve();
      });

      expect(mockAuthStorage.unlockVault).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: /unlocking/i })).toBeDisabled();

      await act(async () => {
        vi.advanceTimersByTime(1_000);
        await Promise.resolve();
      });

      expect(
        screen.getByRole("heading", {
          name: /unlock your secure offline data/i,
        })
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /unlocking/i })).toBeDisabled();
      expect(mockAuthStorage.unlockVault).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders the vault lock state on protected routes before loading the app shell", async () => {
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Locked User",
      email: "locked@secpal.dev",
      emailVerified: true,
    });
    authStorage.lockVault?.();
    window.history.replaceState({}, "", "/customers");
    mockLoadAuthenticatedAppModule.mockRejectedValueOnce(
      createRecoverableLazyModuleError(
        "The protected app shell is temporarily unavailable on this device.",
        new TypeError("Failed to fetch dynamically imported module")
      )
    );

    await renderWithI18n(<App />);

    expect(
      screen.getByRole("heading", {
        name: /unlock your secure offline data/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/we couldn't restore your secure session/i)
    ).not.toBeInTheDocument();
    expect(mockLoadAuthenticatedAppModule).not.toHaveBeenCalled();
  });

  it("renders login form", async () => {
    await renderWithI18n(<App />);
    expect(
      screen.queryByText(/Your digital guard companion/i)
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  });

  it("keeps native login non-interactive while snapshotless rehydration is pending", async () => {
    vi.useFakeTimers();
    const currentUser = createDeferredPromise<{
      id: string;
      name: string;
      email: string;
      emailVerified: boolean;
    }>();

    createAndroidRuntimeBootstrapBridge({
      configured: true,
      getCurrentUser: vi.fn(() => currentUser.promise),
    });

    try {
      await renderWithI18n(<App />);
      await act(async () => {
        await Promise.resolve();
        vi.advanceTimersByTime(1_000);
        await Promise.resolve();
      });

      expect(
        screen.getByRole("status", { name: /loading login/i })
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/email/i)).toBeDisabled();
      expect(
        screen.queryByRole("form", { name: /login form/i })
      ).not.toBeInTheDocument();

      currentUser.resolve({
        id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
        name: "Configured User",
        email: "configured.user@secpal.dev",
        emailVerified: true,
      });
      await act(async () => {
        await Promise.resolve();
      });
      vi.useRealTimers();

      await waitFor(() => {
        expect(window.location.pathname).toBe("/");
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders language switcher on login page", async () => {
    await renderWithI18n(<App />);
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("redirects authenticated users away from the login route", async () => {
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Active User",
      email: "guard@secpal.dev",
      emailVerified: true,
      employee: {
        id: "employee-1",
        status: "active",
      },
    });

    await renderWithI18n(<App />);

    await waitFor(
      () => {
        expect(window.location.pathname).toBe("/");
      },
      { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
    );

    expect(
      await screen.findByRole(
        "heading",
        { name: /welcome to secpal/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /log in/i })
    ).not.toBeInTheDocument();
  });

  it("shows recovery UI when the protected app shell chunk cannot be loaded and recovers on retry", async () => {
    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Active User",
      email: "guard@secpal.dev",
      emailVerified: true,
    });
    mockLoadAuthenticatedAppModule.mockRejectedValueOnce(
      createRecoverableLazyModuleError(
        "The protected app shell is temporarily unavailable on this device.",
        new TypeError("Failed to fetch dynamically imported module")
      )
    );

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", {
        name: /still loading your secure session/i,
      })
    ).toBeInTheDocument();
    expect(screen.getByTestId("update-prompt")).toBeInTheDocument();

    mockLoadAuthenticatedAppModule.mockImplementationOnce(
      () => import("./AuthenticatedApp")
    );

    await act(async () => {
      screen.getByRole("button", { name: /retry/i }).click();
      await Promise.resolve();
    });

    expect(
      await screen.findByRole(
        "heading",
        { name: /welcome to secpal/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
  });

  it("redirects browser-session users away from the login route even without a local auth snapshot", async () => {
    mockGetCurrentUser.mockResolvedValueOnce({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Recovered Session User",
      email: "recovered-session@secpal.dev",
      emailVerified: true,
      roles: [],
      permissions: [],
      hasCustomerAccess: false,
      hasSiteAccess: false,
    });

    await renderWithI18n(<App />);

    await waitFor(
      () => {
        expect(window.location.pathname).toBe("/");
      },
      { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
    );

    expect(
      await screen.findByRole(
        "heading",
        { name: /welcome to secpal/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /log in/i })
    ).not.toBeInTheDocument();
  });

  it("keeps protected deep links while browser-session bootstrap is still pending", async () => {
    window.history.replaceState({}, "", "/customers/123/edit");
    mockGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise(() => undefined) as ReturnType<typeof mockGetCurrentUser>
    );

    await renderWithI18n(<App />);

    expect(
      screen.getByRole("status", { name: /loading page/i })
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/customers/123/edit");
  });

  it("does not probe /v1/me on the public login route when no csrf cookie or redirect hint exists", async () => {
    clearXsrfCookie();

    await renderWithI18n(<App />);

    await waitFor(
      () => {
        expect(screen.getByLabelText(/email/i)).toBeEnabled();
      },
      { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
    );

    expect(mockGetCurrentUser).not.toHaveBeenCalled();
    expect(mockFetchCsrfToken).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/login");
  });

  it("restores a valid browser session on a protected route even when no local auth snapshot is available", async () => {
    window.history.replaceState({}, "", "/");

    mockGetCurrentUser.mockResolvedValueOnce({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Recovered Session User",
      email: "recovered-session@secpal.dev",
      emailVerified: true,
      roles: [],
      permissions: [],
      hasCustomerAccess: false,
      hasSiteAccess: false,
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole(
        "heading",
        { name: /welcome to secpal/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("keeps protected routes on a neutral loader while browser-session recovery is pending", async () => {
    window.history.replaceState({}, "", "/");

    mockGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise(() => undefined) as ReturnType<typeof mockGetCurrentUser>
    );

    await renderWithI18n(<App />);

    expect(window.location.pathname).toBe("/");

    expect(
      screen.getByRole("status", { name: /loading page/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId("update-prompt")).toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: /loading login/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
  });

  it("redirects protected routes to login when no local auth snapshot or readable csrf cookie exists", async () => {
    window.history.replaceState({}, "", "/");
    clearXsrfCookie();
    mockGetCurrentUser.mockRejectedValueOnce(
      new AuthApiError(
        "Current user fetch failed: Failed to fetch",
        undefined,
        undefined,
        "NETWORK_ERROR"
      )
    );

    await renderWithI18n(<App />);

    await waitForPathname("/login");

    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(mockGetCurrentUser).toHaveBeenCalledTimes(1);
  });

  it("redirects protected routes to login when bootstrap without a local auth snapshot or readable csrf cookie times out", async () => {
    window.history.replaceState({}, "", "/");
    clearXsrfCookie();
    vi.useFakeTimers();
    const lateUser = {
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Late Bootstrap User",
      email: "late-bootstrap@secpal.dev",
      emailVerified: true,
      roles: [],
      permissions: [],
      hasCustomerAccess: false,
      hasSiteAccess: false,
    };
    let resolveCurrentUser: ((value: typeof lateUser) => void) | undefined;
    mockGetCurrentUser.mockImplementationOnce(
      () =>
        new Promise<typeof lateUser>((resolve) => {
          resolveCurrentUser = resolve;
        }) as ReturnType<typeof mockGetCurrentUser>
    );

    try {
      await renderWithI18n(<App />);

      await act(async () => {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await Promise.resolve();
        }
      });

      expect(mockGetCurrentUser).toHaveBeenCalledTimes(1);

      await act(async () => {
        vi.advanceTimersByTime(ROUTE_NAVIGATION_TIMEOUT_MS);
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await Promise.resolve();
        }
      });

      expect(window.location.pathname).toBe("/login");
      expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
      expect(mockGetCurrentUser).toHaveBeenCalledTimes(1);
      expect(mockAuthStorage.setUser).not.toHaveBeenCalled();

      await act(async () => {
        resolveCurrentUser?.(lateUser);
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await Promise.resolve();
        }
      });

      expect(window.location.pathname).toBe("/login");
      expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
      expect(mockAuthStorage.setUser).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows bootstrap recovery in place after protected-route session restore fails and allows retry", async () => {
    const recoveredUser = {
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Recovered Session User",
      email: "recovered-session@secpal.dev",
      emailVerified: true,
      roles: [],
      permissions: [],
      hasCustomerAccess: false,
      hasSiteAccess: false,
    };

    const bootstrapError = new AuthApiError(
      "Current user fetch failed: expected application/json response from API",
      undefined,
      404
    );
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    window.history.replaceState({}, "", "/");
    mockGetCurrentUser
      .mockRejectedValueOnce(bootstrapError)
      .mockResolvedValueOnce(recoveredUser);

    await renderWithI18n(<App />);

    expect(window.location.pathname).toBe("/");

    expect(
      await screen.findByRole("heading", {
        name: /still loading your secure session/i,
      })
    ).toBeInTheDocument();

    await act(async () => {
      screen.getByRole("button", { name: /retry/i }).click();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockGetCurrentUser).toHaveBeenCalledTimes(2);
    });

    await waitFor(
      () => {
        expect(window.location.pathname).toBe("/");
      },
      { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
    );

    expect(
      await screen.findByRole(
        "heading",
        { name: /welcome to secpal/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "Auth bootstrap revalidation failed with a non-retriable response; holding protected routes behind recovery UI.",
      bootstrapError
    );
    consoleWarnSpy.mockRestore();
  });

  it("keeps protected deep links during bootstrap recovery and retry", async () => {
    const bootstrapError = new AuthApiError(
      "Current user fetch failed: Network down",
      undefined,
      undefined,
      "NETWORK_ERROR"
    );
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    window.history.replaceState({}, "", "/customers/new");
    mockGetCurrentUser.mockRejectedValue(bootstrapError);

    await renderWithI18n(<App />);

    expect(
      await screen.findByRole("heading", {
        name: /still loading your secure session/i,
      })
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/customers/new");

    await act(async () => {
      mockGetCurrentUser.mockResolvedValueOnce({
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "Recovered Session User",
        email: "recovered-session@secpal.dev",
        emailVerified: true,
        permissions: ["customers.read"],
        roles: [],
        hasCustomerAccess: false,
        hasSiteAccess: false,
      });
      screen.getByRole("button", { name: /retry/i }).click();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockGetCurrentUser).toHaveBeenCalledTimes(3);
    });

    expect(
      await screen.findByText(
        /The page you requested does not exist/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/customers/new");
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "Auth bootstrap revalidation failed; holding protected routes behind recovery UI.",
      bootstrapError
    );
    consoleWarnSpy.mockRestore();
  });

  it("keeps stale protected-route bootstrap recovery on the protected route instead of redirecting", async () => {
    const bootstrapError = new AuthApiError(
      "Current user fetch failed: expected application/json response from API",
      undefined,
      404
    );
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    window.history.replaceState({}, "", "/");
    mockAuthStorage.hasStoredUser
      .mockImplementationOnce(() => true)
      .mockImplementationOnce(() => true)
      .mockImplementationOnce(() => true);
    mockAuthStorage.getUser.mockResolvedValueOnce(null);
    mockGetCurrentUser.mockRejectedValueOnce(bootstrapError);

    await renderWithI18n(<App />);

    expect(window.location.pathname).toBe("/");

    expect(
      await screen.findByRole("heading", {
        name: /still loading your secure session/i,
      })
    ).toBeInTheDocument();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      "Auth bootstrap revalidation failed with a non-retriable response; holding protected routes behind recovery UI.",
      bootstrapError
    );
    consoleWarnSpy.mockRestore();
  });

  it("shows not found for activity-logs when the user cannot discover that feature", async () => {
    window.history.replaceState({}, "", "/activity-logs");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
      permissions: [],
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Page Not Found/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
  });

  it("shows not found for the legacy organizational-units route when the user lacks organizational access", async () => {
    window.history.replaceState({}, "", "/organizational-units");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Page Not Found/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
  });

  it("shows establishments for a membership with scoped read access", async () => {
    window.history.replaceState({}, "", "/organization");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
    });

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(
      membershipAuthorization({ establishments: "scoped" })
    );
    await renderWithI18n(<App />);

    expect(
      await screen.findByRole(
        "heading",
        { name: /^Establishments$/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Page Not Found/i)).not.toBeInTheDocument();
  });

  it("shows not found for customer routes when the user cannot discover that feature", async () => {
    window.history.replaceState({}, "", "/customers");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
      permissions: [],
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Page Not Found/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
  });

  it("shows not found for site routes when the user cannot discover that feature", async () => {
    window.history.replaceState({}, "", "/sites");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
      permissions: [],
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Page Not Found/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
  });

  it("shows not found for customer-scoped site routes when the user cannot discover that feature", async () => {
    window.history.replaceState({}, "", "/sites/customer/123");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
      permissions: [],
    });

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Page Not Found/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
  });

  it("shows access denied for known customer action routes when the user lacks create permission", async () => {
    window.history.replaceState({}, "", "/customers/new");

    await seedPersistedAuthUser(
      {
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "User",
        email: "user@secpal.dev",
        emailVerified: true,
      },
      true
    );

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(membershipAuthorization({ customers: "scoped" }));

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Access Denied/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/customers/new");
  });

  it("shows access denied for known customer edit routes when the user lacks update permission", async () => {
    window.history.replaceState({}, "", `/customers/${testResourceId}/edit`);

    await seedPersistedAuthUser(
      {
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "User",
        email: "user@secpal.dev",
        emailVerified: true,
      },
      true
    );

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(membershipAuthorization({ customers: "scoped" }));
    vi.mocked(
      uiAuthorizationApi.getResourceUiAuthorization
    ).mockResolvedValueOnce({ context: authorizationContext(), actions: [] });

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Access Denied/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe(`/customers/${testResourceId}/edit`);
  });

  it("shows access denied for known site action routes when the user lacks create permission", async () => {
    window.history.replaceState({}, "", "/sites/new");

    await seedPersistedAuthUser(
      {
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "User",
        email: "user@secpal.dev",
        emailVerified: true,
      },
      true
    );

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(membershipAuthorization({ sites: "scoped" }));

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Access Denied/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/sites/new");
  });

  it("shows access denied for known site edit routes when the user lacks update permission", async () => {
    window.history.replaceState({}, "", `/sites/${testResourceId}/edit`);

    await seedPersistedAuthUser(
      {
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "User",
        email: "user@secpal.dev",
        emailVerified: true,
      },
      true
    );

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(membershipAuthorization({ sites: "scoped" }));
    vi.mocked(
      uiAuthorizationApi.getResourceUiAuthorization
    ).mockResolvedValueOnce({ context: authorizationContext(), actions: [] });

    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Access Denied/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe(`/sites/${testResourceId}/edit`);
  });

  it("shows access denied for known employee action routes when the user lacks create permission", async () => {
    window.history.replaceState({}, "", "/employees/create");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
    });

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(membershipAuthorization({ employees: "scoped" }));
    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Access Denied/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/employees/create");
  });

  it("shows access denied for known employee edit routes when the user lacks update permission", async () => {
    window.history.replaceState({}, "", "/employees/123/edit");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
    });

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(membershipAuthorization({ employees: "scoped" }));
    vi.mocked(
      uiAuthorizationApi.getResourceUiAuthorization
    ).mockResolvedValueOnce({ context: authorizationContext(), actions: [] });
    await renderWithI18n(<App />);

    expect(
      await screen.findByText(
        /Access Denied/i,
        {},
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/employees/123/edit");
  });

  it("renders employee contacts edit route for users with employee update permission", async () => {
    window.history.replaceState({}, "", "/employees/123/edit/contacts");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "User",
      email: "user@secpal.dev",
      emailVerified: true,
    });

    vi.mocked(
      uiAuthorizationApi.getMembershipUiAuthorization
    ).mockResolvedValueOnce(membershipAuthorization({ employees: "scoped" }));
    vi.mocked(
      uiAuthorizationApi.getResourceUiAuthorization
    ).mockResolvedValueOnce({
      context: authorizationContext(),
      actions: ["employees.update"],
    });
    await renderWithI18n(<App />);

    expect(
      await screen.findByRole(
        "button",
        { name: /back to employee/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/employees/123/edit/contacts");
  });

  it("redirects pre-contract authenticated users from the app home route to onboarding and shows a clear notice", async () => {
    window.history.replaceState({}, "", "/");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Pre-Contract User",
      email: "new.hire@secpal.dev",
      emailVerified: true,
      employee: {
        id: "employee-1",
        status: "pre_contract",
        onboarding_workflow: {
          status: "account_initialized",
        },
      },
    });

    await renderWithI18n(<App />);

    await waitForPathname("/onboarding");
    expect(
      await screen.findByText(
        /your onboarding is not complete yet\. please complete onboarding/i
      )
    ).toBeInTheDocument();
  });

  it.each([
    "/",
    "/profile",
    "/settings",
    "/customers",
    "/sites",
    "/employees",
    "/organization",
    "/activity-logs",
  ])(
    "redirects unverified pre-contract users from %s to onboarding before email verification",
    async (path) => {
      window.history.replaceState({}, "", path);

      await seedPersistedAuthUser({
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "Pre-Contract User",
        email: "new.hire@secpal.dev",
        emailVerified: false,
        hasCustomerAccess: true,
        hasSiteAccess: true,
        permissions: [
          "customers.view",
          "sites.view",
          "employees.view",
          "activity_logs.view",
        ],
        employee: {
          id: "employee-1",
          status: "pre_contract",
          onboarding_workflow: {
            status: "account_initialized",
          },
        },
      });

      await renderWithI18n(<App />);

      await waitFor(
        () => {
          expect(window.location.pathname).toBe("/onboarding");
        },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      );
    }
  );

  it("preserves the original deep link without trusting a stale browser pre-contract snapshot", async () => {
    window.history.replaceState({}, "", "/settings");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Stale Snapshot User",
      email: "stale.snapshot@secpal.dev",
      emailVerified: false,
      employee: {
        id: "employee-1",
        status: "pre_contract",
        onboarding_workflow: {
          status: "account_initialized",
        },
      },
    });

    vi.mocked(authTransport.getAuthTransport).mockRestore();
    mockGetCurrentUser.mockResolvedValue(
      sanitizePersistedAuthUser({
        id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
        name: "Active User",
        email: "guard@secpal.dev",
        emailVerified: true,
        employee: {
          id: "employee-2",
          status: "active",
          onboarding_workflow: {
            status: "active",
          },
        },
      })
    );

    await renderWithI18n(<App />);

    await waitFor(
      () => {
        expect(window.location.pathname).toBe("/settings");
      },
      { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
    );

    expect(
      await screen.findByRole("heading", {
        name: /settings/i,
      })
    ).toBeInTheDocument();
  });

  it("renders onboarding-only routes without the normal application navigation for pre-contract users", async () => {
    window.history.replaceState({}, "", "/onboarding");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Pre-Contract User",
      email: "new.hire@secpal.dev",
      emailVerified: true,
      employee: {
        id: "employee-1",
        status: "pre_contract",
        onboarding_workflow: {
          status: "changes_requested",
        },
      },
    });

    await renderWithI18n(<App />);

    await waitForPathname("/onboarding");

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /sign out/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("link", { name: /home/i })
    ).not.toBeInTheDocument();
  });

  it("redirects active authenticated users away from onboarding-only routes", async () => {
    window.history.replaceState({}, "", "/onboarding");

    await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Active User",
      email: "guard@secpal.dev",
      emailVerified: true,
      employee: {
        id: "employee-2",
        status: "active",
        onboarding_workflow: {
          status: "active",
        },
      },
    });

    await renderWithI18n(<App />);

    await waitFor(
      () => {
        expect(window.location.pathname).toBe("/");
      },
      { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
    );

    expect(
      await screen.findByRole(
        "heading",
        { name: /welcome to secpal/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();
  });

  it("redirects native-bridge users to login after a direct bridge logout", async () => {
    window.history.replaceState({}, "", "/");

    const persistedUser = await seedPersistedAuthUser({
      id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
      name: "Native User",
      email: "native@secpal.dev",
      emailVerified: true,
      employee: {
        id: "employee-3",
        status: "active",
      },
    });

    (
      globalThis as {
        SecPalNativeAuthBridge?: {
          login(credentials: {
            email: string;
            password: string;
          }): Promise<unknown>;
          logout(): Promise<void>;
          getCurrentUser(): Promise<unknown>;
        };
      }
    ).SecPalNativeAuthBridge = {
      login: vi.fn(),
      logout: vi.fn(),
      getCurrentUser: vi.fn().mockResolvedValue(persistedUser),
    };

    vi.mocked(authTransport.getAuthTransport).mockRestore();
    await renderWithI18n(<App />);

    expect(
      await screen.findByRole(
        "heading",
        { name: /welcome to secpal/i },
        { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
      )
    ).toBeInTheDocument();

    await act(async () => {
      await (
        globalThis as {
          SecPalNativeAuthBridge?: {
            logout(): Promise<void>;
          };
        }
      ).SecPalNativeAuthBridge?.logout();
      await Promise.resolve();
      await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
    });

    await waitFor(
      () => {
        expect(window.location.pathname).toBe("/login");
      },
      { timeout: ROUTE_NAVIGATION_TIMEOUT_MS }
    );

    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  });

  it("redirects unauthenticated users from the protected onboarding route to login", async () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});

    window.history.replaceState({}, "", "/onboarding");

    await renderWithI18n(<App />);

    await waitForPathname("/login");

    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => globalThis.setTimeout(resolve, 0));
    });

    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(consoleWarn).not.toHaveBeenCalledWith(
      "Failed to clear offline vault tables on logout:",
      expect.anything()
    );
    expect(consoleWarn).not.toHaveBeenCalledWith(
      "Failed to reset analytics state during logout:",
      expect.anything()
    );
  });
});
