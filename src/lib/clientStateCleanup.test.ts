// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authStorage } from "../services/storage";
import { db } from "./db";
import {
  getOrCreateBrowserPushInstallationId,
  peekBrowserPushInstallationId,
} from "./browserPushState";
import {
  clearBrowserPushClientState,
  clearDestructiveSensitiveClientState,
  clearMembershipClientState,
  clearTrailingSensitiveClientState,
  SENSITIVE_CACHE_NAMES,
} from "./clientStateCleanup";
import {
  getActiveOfflineVaultSession,
  setActiveOfflineVaultSession,
} from "./offlineVaultRuntime";
import {
  AUTH_USER_REVALIDATION_REQUIRED_KEY,
  AUTH_VAULT_STORAGE_KEY,
} from "./offlineVault";

import {
  readOfflineSessionState,
  writeOfflineSessionState,
} from "./offlineSessionState";

const mockCaches = {
  keys: vi.fn(),
  delete: vi.fn(),
};

const mockPushSubscription = {
  unsubscribe: vi.fn().mockResolvedValue(true),
};

const mockPushManager = {
  getSubscription: vi.fn(),
};

function createDeferredPromise<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

function startDestructiveCleanup() {
  return clearDestructiveSensitiveClientState({
    signal: new AbortController().signal,
  });
}

describe("sensitive client state cleanup", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    await db.delete();
    await db.open();

    localStorage.clear();
    sessionStorage.clear();

    // @ts-expect-error Test cache API mock
    globalThis.caches = mockCaches;

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: mockPushManager,
        }),
        ready: Promise.resolve({
          pushManager: mockPushManager,
        }),
      },
      configurable: true,
      writable: true,
    });

    mockCaches.keys.mockResolvedValue([]);
    mockCaches.delete.mockResolvedValue(true);
    mockPushManager.getSubscription.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("transactionally clears the auth database and separately clears sensitive caches", async () => {
    localStorage.setItem("auth_user", "opaque-auth-storage-envelope");
    localStorage.setItem("auth_token", "legacy-token");
    localStorage.setItem(
      "secpal-notification-preferences",
      JSON.stringify([{ category: "alerts", enabled: false }])
    );
    localStorage.setItem(
      AUTH_VAULT_STORAGE_KEY,
      JSON.stringify({ scheme: "pbkdf2-aes-cbc-hmac-sha256-vault" })
    );
    localStorage.setItem(AUTH_USER_REVALIDATION_REQUIRED_KEY, "1");
    localStorage.setItem("locale", "de");
    sessionStorage.setItem("share-draft", "pending");

    await db.analytics.add({
      type: "page_view",
      category: "navigation",
      action: "open",
      timestamp: Date.now(),
      synced: false,
      sessionId: "session-1",
    });
    await db.organizationalUnitCache.add({
      id: "org-1",
      type: "company",
      name: "SecPal GmbH",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      cachedAt: new Date(),
      lastSynced: new Date(),
    });

    mockCaches.keys.mockResolvedValue([
      "static-assets",
      SENSITIVE_CACHE_NAMES[0],
      SENSITIVE_CACHE_NAMES[2],
    ]);
    mockCaches.delete.mockResolvedValue(true);

    await startDestructiveCleanup();
    await clearTrailingSensitiveClientState();

    expect(localStorage.getItem("auth_user")).toBeNull();
    expect(localStorage.getItem("auth_token")).toBeNull();
    expect(localStorage.getItem("secpal-notification-preferences")).toBeNull();
    expect(localStorage.getItem(AUTH_VAULT_STORAGE_KEY)).toBeNull();
    expect(
      localStorage.getItem(AUTH_USER_REVALIDATION_REQUIRED_KEY)
    ).toBeNull();
    expect(localStorage.getItem("locale")).toBe("de");
    expect(sessionStorage.getItem("share-draft")).toBeNull();

    expect(await db.analytics.count()).toBe(0);
    expect(await db.organizationalUnitCache.count()).toBe(0);

    expect(mockCaches.delete).toHaveBeenCalledWith(SENSITIVE_CACHE_NAMES[0]);
    expect(mockCaches.delete).toHaveBeenCalledWith(SENSITIVE_CACHE_NAMES[2]);
    expect(mockCaches.delete).not.toHaveBeenCalledWith("static-assets");
  });

  it("invalidates scoped storage and push while retaining encrypted pending records", async () => {
    const record = {
      recordId: "encrypted-record",
      version: 1,
      ciphertext: "opaque",
      iv: "iv",
      authTag: "tag",
    };
    const pendingId = await db.vaultAnalytics.add({
      ...record,
      timestamp: 1,
      synced: false,
    });
    const now = new Date();
    await db.vaultOrganizationalUnitCache.add({
      ...record,
      id: "cached-unit",
      cachedAt: now,
      lastSynced: now,
    });
    mockCaches.keys.mockResolvedValue(["api-users", "html-shell"]);
    mockPushManager.getSubscription.mockResolvedValueOnce(mockPushSubscription);
    const close = vi.fn();
    vi.mocked(navigator.serviceWorker.getRegistration)
      .mockResolvedValueOnce({
        pushManager: mockPushManager,
      } as unknown as ServiceWorkerRegistration)
      .mockResolvedValueOnce({
        getNotifications: async () => [{ close }],
      } as unknown as ServiceWorkerRegistration);
    getOrCreateBrowserPushInstallationId();

    await writeOfflineSessionState(true);
    const controller = new AbortController();
    await clearMembershipClientState(controller.signal, () => true);

    expect(await db.vaultOrganizationalUnitCache.count()).toBe(0);
    expect(await db.vaultAnalytics.get(pendingId)).toMatchObject({
      synced: false,
      ciphertext: "opaque",
    });
    expect(mockCaches.delete).toHaveBeenCalledExactlyOnceWith("api-users");
    await expect(readOfflineSessionState()).resolves.toEqual({
      isAuthenticated: false,
    });
    expect(mockPushSubscription.unsubscribe).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(peekBrowserPushInstallationId()).toBeNull();
  });

  it("does not start IndexedDB cleanup after lifecycle invalidation", async () => {
    const controller = new AbortController();
    const transaction = vi.spyOn(db, "transaction");
    controller.abort();

    await expect(
      clearDestructiveSensitiveClientState({ signal: controller.signal })
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("does not start a delayed IndexedDB transaction after cleanup times out", async () => {
    vi.useFakeTimers();
    const transactionMayStart = createDeferredPromise<void>();
    const clearSpies = db.tables.map((table) => vi.spyOn(table, "clear"));
    vi.spyOn(db, "transaction").mockImplementation((async (
      ...args: unknown[]
    ) => {
      const operation = args[args.length - 1] as () => Promise<void>;
      await transactionMayStart.promise;
      return operation();
    }) as typeof db.transaction);
    try {
      const cleanupPromise = authStorage.clear({ sensitive: true });
      const cleanupAssertion = expect(cleanupPromise).rejects.toMatchObject({
        name: "TimeoutError",
      });
      await vi.advanceTimersByTimeAsync(5_000);

      await cleanupAssertion;
      transactionMayStart.resolve();
      await Promise.resolve();
      await Promise.resolve();

      for (const clearSpy of clearSpies) {
        expect(clearSpy).not.toHaveBeenCalled();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps unbounded Cache API work outside destructive lifecycle cleanup", async () => {
    mockCaches.keys.mockResolvedValue([SENSITIVE_CACHE_NAMES[0]]);
    mockCaches.delete.mockReturnValue(new Promise<boolean>(() => {}));

    await expect(startDestructiveCleanup()).resolves.toBeUndefined();

    expect(mockCaches.keys).not.toHaveBeenCalled();
    expect(mockCaches.delete).not.toHaveBeenCalled();
  });

  it("does not fail when Cache API is unavailable", async () => {
    // @ts-expect-error Simulate unsupported Cache API
    delete globalThis.caches;

    await expect(clearTrailingSensitiveClientState()).resolves.not.toThrow();
  });

  it("unsubscribes the existing browser push subscription and clears the local installation id", async () => {
    const installationId = getOrCreateBrowserPushInstallationId();

    mockPushManager.getSubscription.mockResolvedValueOnce(mockPushSubscription);

    await clearBrowserPushClientState();

    expect(mockPushSubscription.unsubscribe).toHaveBeenCalledTimes(1);
    expect(installationId).not.toBeNull();
    expect(peekBrowserPushInstallationId()).toBeNull();
  });

  it("does not wait for a future service worker registration during browser push cleanup", async () => {
    const getRegistration = vi.fn().mockResolvedValue(undefined);
    const ready = new Promise<ServiceWorkerRegistration>(() => {
      // Intentionally pending to prove cleanup never waits for readiness.
    });

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration,
        ready,
      },
      writable: true,
    });

    const cleanup = clearBrowserPushClientState();
    await Promise.resolve();

    expect(getRegistration).toHaveBeenCalledTimes(1);
    await cleanup;
  });

  it("treats a missing service worker registration lookup as unsupported", async () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        ready: new Promise<ServiceWorkerRegistration>(() => {
          // Intentionally pending to model an unsupported registration lookup.
        }),
      },
      writable: true,
    });

    await expect(clearBrowserPushClientState()).resolves.toBeUndefined();

    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it("clears the offline vault runtime without lazy module work", async () => {
    const rootKeyBytes = new Uint8Array([1, 2, 3]);
    setActiveOfflineVaultSession({ rootKeyBytes });
    localStorage.setItem("auth_user", "opaque-auth-storage-envelope");
    localStorage.setItem("auth_vault_state", '{"scheme":"secpal-auth-vault"}');
    sessionStorage.setItem("share-draft", "pending");

    await db.analytics.add({
      type: "page_view",
      category: "navigation",
      action: "open",
      timestamp: Date.now(),
      synced: false,
      sessionId: "session-1",
    });

    await expect(startDestructiveCleanup()).resolves.not.toThrow();

    expect(localStorage.getItem("auth_user")).toBeNull();
    expect(localStorage.getItem("auth_vault_state")).toBeNull();
    expect(sessionStorage.getItem("share-draft")).toBeNull();
    await db.open();
    expect(await db.analytics.count()).toBe(0);
    expect(getActiveOfflineVaultSession()).toBeNull();
    expect(rootKeyBytes).toEqual(new Uint8Array([0, 0, 0]));
  });
});
