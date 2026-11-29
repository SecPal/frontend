// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isAuthSessionChangedMessage,
  OFFLINE_SESSION_DB_NAME,
  OFFLINE_SESSION_STATE_TIMEOUT_MS,
  readOfflineSessionState,
  shouldRedirectOpenClientsForAuthSessionChangedMessage,
  writeOfflineSessionState,
} from "./offlineSessionState";

describe("offlineSessionState", () => {
  describe("isAuthSessionChangedMessage", () => {
    it("accepts an omitted redirectOpenClients flag for legacy clients", () => {
      expect(
        isAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: false,
        })
      ).toBe(true);
    });

    it("accepts an explicitly undefined optional redirectOpenClients flag", () => {
      expect(
        isAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: false,
          redirectOpenClients: undefined,
        })
      ).toBe(true);
    });

    it("rejects a non-boolean redirectOpenClients flag", () => {
      expect(
        isAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: false,
          redirectOpenClients: "true",
        })
      ).toBe(false);
    });
  });

  describe("shouldRedirectOpenClientsForAuthSessionChangedMessage", () => {
    it("redirects logged-out legacy messages without an explicit redirect flag", () => {
      expect(
        shouldRedirectOpenClientsForAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: false,
        })
      ).toBe(true);
    });

    it("redirects logged-out messages only when the explicit redirect flag is true", () => {
      expect(
        shouldRedirectOpenClientsForAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: false,
          redirectOpenClients: true,
        })
      ).toBe(true);
      expect(
        shouldRedirectOpenClientsForAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: false,
          redirectOpenClients: false,
        })
      ).toBe(false);
      expect(
        shouldRedirectOpenClientsForAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: false,
          redirectOpenClients: undefined,
        })
      ).toBe(false);
    });

    it("does not redirect authenticated messages", () => {
      expect(
        shouldRedirectOpenClientsForAuthSessionChangedMessage({
          type: "AUTH_SESSION_CHANGED",
          isAuthenticated: true,
        })
      ).toBe(false);
    });
  });

  describe("without IndexedDB", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("provides no worker authority and skips writing", async () => {
      vi.stubGlobal("indexedDB", undefined);
      await expect(readOfflineSessionState()).resolves.toBeNull();
      await expect(writeOfflineSessionState(true)).resolves.toBeUndefined();
    });
  });

  describe("persisted worker state", () => {
    let factory: IDBFactory;

    beforeEach(() => {
      factory = new IDBFactory();
      vi.stubGlobal("indexedDB", factory);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    function deferDatabaseOpen() {
      const request = {} as IDBOpenDBRequest;
      vi.spyOn(factory, "open").mockReturnValueOnce(request);

      return async () => {
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          const connection = factory.open(OFFLINE_SESSION_DB_NAME, 1);
          connection.onsuccess = () => resolve(connection.result);
          connection.onerror = () => reject(connection.error);
        });

        Object.defineProperty(request, "result", { value: database });
        const close = vi.spyOn(database, "close");
        request.onsuccess?.call(request, new Event("success"));
        return close;
      };
    }

    it("stores only the current authentication flag for the worker", async () => {
      await expect(readOfflineSessionState()).resolves.toBeNull();
      await writeOfflineSessionState(true);
      await expect(readOfflineSessionState()).resolves.toEqual({
        isAuthenticated: true,
      });
      await writeOfflineSessionState(false);
      await expect(readOfflineSessionState()).resolves.toEqual({
        isAuthenticated: false,
      });
    });

    it("bounds stalled browser storage and prevents late writes against a newer state", async () => {
      await writeOfflineSessionState(false);
      const finishOldOpen = deferDatabaseOpen();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      const stale = writeOfflineSessionState(true);
      const timedOut = expect(stale).rejects.toMatchObject({
        name: "TimeoutError",
      });
      await vi.advanceTimersByTimeAsync(OFFLINE_SESSION_STATE_TIMEOUT_MS);
      await timedOut;
      vi.useRealTimers();

      await writeOfflineSessionState(false);
      const closed = await finishOldOpen();
      expect(closed).toHaveBeenCalledOnce();
      await expect(readOfflineSessionState()).resolves.toEqual({
        isAuthenticated: false,
      });
    });

    it("evaluates the writer's ownership after any older operation", async () => {
      await writeOfflineSessionState(true);
      const finishOldOpen = deferDatabaseOpen();
      let isCurrent = true;
      const stale = writeOfflineSessionState(true, () => isCurrent);

      isCurrent = false;
      await writeOfflineSessionState(false);
      await finishOldOpen();
      await stale;
      await expect(readOfflineSessionState()).resolves.toEqual({
        isAuthenticated: false,
      });
    });

    it("cancels an active write and rolls its transaction back", async () => {
      await writeOfflineSessionState(false);
      const owner = new AbortController();
      let observePut: () => void = () => {};
      const putStarted = new Promise<void>((resolve) => {
        observePut = resolve;
      });
      const put = IDBObjectStore.prototype.put;
      vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(
        function (this: IDBObjectStore, ...args) {
          const request = put.apply(this, args);
          observePut();
          return request;
        }
      );

      const stale = writeOfflineSessionState(true, () => true, owner.signal);
      const aborted = expect(stale).rejects.toMatchObject({
        name: "AbortError",
      });
      await putStarted;
      owner.abort();
      await aborted;
      await expect(readOfflineSessionState()).resolves.toEqual({
        isAuthenticated: false,
      });
    });

    it("returns no notification authority when the store cannot be opened", async () => {
      vi.spyOn(factory, "open").mockImplementationOnce(() => {
        throw new DOMException("Storage unavailable.", "SecurityError");
      });
      await expect(readOfflineSessionState()).resolves.toBeNull();
    });
  });
});
