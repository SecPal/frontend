// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authLifecycle } from "./authLifecycle";
import { syncOfflineSessionAccess } from "./serviceWorkerSession";
import { writeOfflineSessionState } from "./offlineSessionState";
import { AUTH_LOGOUT_BARRIER_KEY } from "./offlineVaultKeys";

vi.mock("./offlineSessionState", () => ({
  writeOfflineSessionState: vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined),
}));

const mockWriteOfflineSessionState = vi.mocked(writeOfflineSessionState);

function defineServiceWorker(value: unknown): void {
  Object.defineProperty(navigator, "serviceWorker", {
    value,
    writable: true,
    configurable: true,
  });
}

function removeServiceWorker(): void {
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
}

describe("syncOfflineSessionAccess", () => {
  beforeEach(() => {
    mockWriteOfflineSessionState.mockClear().mockResolvedValue(undefined);
  });

  afterEach(() => {
    removeServiceWorker();
  });

  it("always writes the offline session state regardless of SW availability", async () => {
    await syncOfflineSessionAccess(true);
    expect(mockWriteOfflineSessionState).toHaveBeenCalledWith(
      true,
      expect.any(Function),
      authLifecycle.current().signal
    );

    await syncOfflineSessionAccess(false);
    expect(mockWriteOfflineSessionState).toHaveBeenCalledWith(
      false,
      expect.any(Function),
      authLifecycle.current().signal
    );
  });

  it("resolves without error when serviceWorker API is unavailable (jsdom default)", async () => {
    // In jsdom, navigator.serviceWorker is undefined → exercises the early-return path.
    removeServiceWorker();
    await expect(syncOfflineSessionAccess(true)).resolves.toBeUndefined();
    expect(mockWriteOfflineSessionState).toHaveBeenCalledWith(
      true,
      expect.any(Function),
      authLifecycle.current().signal
    );
  });

  it("ties logout writes to the durable barrier when present", async () => {
    localStorage.setItem(AUTH_LOGOUT_BARRIER_KEY, "logout-barrier");
    try {
      await syncOfflineSessionAccess(false);
      expect(mockWriteOfflineSessionState).toHaveBeenCalledWith(
        false,
        expect.any(Function),
        undefined
      );
    } finally {
      localStorage.removeItem(AUTH_LOGOUT_BARRIER_KEY);
    }
  });

  describe("when ServiceWorker API is available", () => {
    const mockPostMessage = vi.fn<() => void>();

    beforeEach(() => {
      mockPostMessage.mockClear();
    });

    it("posts AUTH_SESSION_CHANGED to the controller when available", async () => {
      const mockController = { postMessage: mockPostMessage };
      defineServiceWorker({
        controller: mockController,
        ready: Promise.resolve({
          active: null,
          waiting: null,
          installing: null,
        }),
      });

      await syncOfflineSessionAccess(true);

      expect(mockPostMessage).toHaveBeenCalledWith({
        type: "AUTH_SESSION_CHANGED",
        isAuthenticated: true,
        redirectOpenClients: false,
      });
    });

    it("posts AUTH_SESSION_CHANGED with isAuthenticated=false without redirecting open clients by default", async () => {
      const mockController = { postMessage: mockPostMessage };
      defineServiceWorker({
        controller: mockController,
        ready: Promise.resolve({
          active: null,
          waiting: null,
          installing: null,
        }),
      });

      await syncOfflineSessionAccess(false);

      expect(mockPostMessage).toHaveBeenCalledWith({
        type: "AUTH_SESSION_CHANGED",
        isAuthenticated: false,
        redirectOpenClients: false,
      });
    });

    it("can request open-client redirects for explicit logout", async () => {
      const mockController = { postMessage: mockPostMessage };
      defineServiceWorker({
        controller: mockController,
        ready: Promise.resolve({
          active: null,
          waiting: null,
          installing: null,
        }),
      });

      await syncOfflineSessionAccess(false, { redirectOpenClients: true });

      expect(mockPostMessage).toHaveBeenCalledWith({
        type: "AUTH_SESSION_CHANGED",
        isAuthenticated: false,
        redirectOpenClients: true,
      });
    });

    it("does not post an older offline grant after service-worker readiness stalls", async () => {
      let workerReady!: (registration: { active: null }) => void;
      const ready = new Promise<{ active: null }>((resolve) => {
        workerReady = resolve;
      });
      const started = new Promise<void>((resolve) => {
        defineServiceWorker({
          controller: { postMessage: mockPostMessage },
          get ready() {
            resolve();
            return ready;
          },
        });
      });

      const previous = syncOfflineSessionAccess(true);
      await started;
      authLifecycle.begin("invalidate");
      const current = syncOfflineSessionAccess(false);
      workerReady({ active: null });
      await Promise.all([previous, current]);

      expect(mockPostMessage).toHaveBeenCalledExactlyOnceWith({
        type: "AUTH_SESSION_CHANGED",
        isAuthenticated: false,
        redirectOpenClients: false,
      });
    });

    it("falls back to active worker when controller is null", async () => {
      const mockActive = { postMessage: mockPostMessage };
      defineServiceWorker({
        controller: null,
        ready: Promise.resolve({
          active: mockActive,
          waiting: null,
          installing: null,
        }),
      });

      await syncOfflineSessionAccess(true);

      expect(mockPostMessage).toHaveBeenCalledWith({
        type: "AUTH_SESSION_CHANGED",
        isAuthenticated: true,
        redirectOpenClients: false,
      });
    });

    it("falls back to waiting worker when controller and active are null", async () => {
      const mockWaiting = { postMessage: mockPostMessage };
      defineServiceWorker({
        controller: null,
        ready: Promise.resolve({
          active: null,
          waiting: mockWaiting,
          installing: null,
        }),
      });

      await syncOfflineSessionAccess(true);

      expect(mockPostMessage).toHaveBeenCalledWith({
        type: "AUTH_SESSION_CHANGED",
        isAuthenticated: true,
        redirectOpenClients: false,
      });
    });

    it("falls back to installing worker when controller, active, and waiting are null", async () => {
      const mockInstalling = { postMessage: mockPostMessage };
      defineServiceWorker({
        controller: null,
        ready: Promise.resolve({
          active: null,
          waiting: null,
          installing: mockInstalling,
        }),
      });

      await syncOfflineSessionAccess(true);

      expect(mockPostMessage).toHaveBeenCalledWith({
        type: "AUTH_SESSION_CHANGED",
        isAuthenticated: true,
        redirectOpenClients: false,
      });
    });

    it("resolves silently when all SW targets are null", async () => {
      defineServiceWorker({
        controller: null,
        ready: Promise.resolve({
          active: null,
          waiting: null,
          installing: null,
        }),
      });

      await expect(syncOfflineSessionAccess(true)).resolves.toBeUndefined();
    });

    it("warns but does not throw when navigator.serviceWorker.ready rejects", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      defineServiceWorker({
        controller: null,
        ready: Promise.reject(new Error("SW registration failed")),
      });

      await expect(syncOfflineSessionAccess(true)).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
    });
  });
});
