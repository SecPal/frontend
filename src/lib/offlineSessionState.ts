// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { awaitAbortable, throwIfAborted } from "./abortablePromise";

export const OFFLINE_SESSION_DB_NAME = "SecPalOfflineSession";
export const OFFLINE_SESSION_STORE_NAME = "state";
export const OFFLINE_SESSION_STATE_KEY = "current";
export const OFFLINE_SESSION_STATE_TIMEOUT_MS = 5_000;

export interface OfflineSessionState {
  isAuthenticated: boolean;
}

export interface AuthSessionChangedMessage {
  type: "AUTH_SESSION_CHANGED";
  isAuthenticated: boolean;
  redirectOpenClients?: boolean;
}

export function isAuthSessionChangedMessage(
  value: unknown
): value is AuthSessionChangedMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const message = value as Record<string, unknown>;
  const hasRedirectOpenClients = Object.prototype.hasOwnProperty.call(
    message,
    "redirectOpenClients"
  );

  return (
    message.type === "AUTH_SESSION_CHANGED" &&
    typeof message.isAuthenticated === "boolean" &&
    (!hasRedirectOpenClients ||
      message.redirectOpenClients === undefined ||
      typeof message.redirectOpenClients === "boolean")
  );
}

export function shouldRedirectOpenClientsForAuthSessionChangedMessage(
  message: AuthSessionChangedMessage
): boolean {
  if (message.isAuthenticated) {
    return false;
  }

  const hasRedirectOpenClients = Object.prototype.hasOwnProperty.call(
    message,
    "redirectOpenClients"
  );

  return !hasRedirectOpenClients || message.redirectOpenClients === true;
}

function openOfflineSessionDatabase(signal: AbortSignal): Promise<IDBDatabase> {
  const request = indexedDB.open(OFFLINE_SESSION_DB_NAME, 1);
  return awaitAbortable(
    new Promise<IDBDatabase>((resolve, reject) => {
      request.onupgradeneeded = () => {
        if (signal.aborted) {
          request.transaction?.abort();
          return;
        }
        request.result.createObjectStore(OFFLINE_SESSION_STORE_NAME);
      };
      request.onsuccess = () => {
        if (signal.aborted) {
          request.result.close();
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }),
    signal
  );
}

async function accessOfflineSessionState(
  update?: (store: IDBObjectStore) => void,
  parentSignal?: AbortSignal
): Promise<unknown> {
  throwIfAborted(parentSignal);
  if (typeof indexedDB === "undefined") {
    return undefined;
  }

  const deadline = new AbortController();
  const signal = parentSignal
    ? AbortSignal.any([deadline.signal, parentSignal])
    : deadline.signal;
  const timeout = setTimeout(() => {
    deadline.abort(
      new DOMException("Offline session storage timed out.", "TimeoutError")
    );
  }, OFFLINE_SESSION_STATE_TIMEOUT_MS);

  try {
    const database = await openOfflineSessionDatabase(signal);
    try {
      throwIfAborted(signal);
      const transaction = database.transaction(
        OFFLINE_SESSION_STORE_NAME,
        update ? "readwrite" : "readonly"
      );
      const store = transaction.objectStore(OFFLINE_SESSION_STORE_NAME);
      const read = store.get(OFFLINE_SESSION_STATE_KEY);
      const abortTransaction = () => {
        try {
          transaction.abort();
        } catch {
          // The transaction already reached its terminal state.
        }
      };
      signal.addEventListener("abort", abortTransaction, { once: true });
      try {
        return await awaitAbortable(
          new Promise<unknown>((resolve, reject) => {
            read.onsuccess = () => {
              // The read runs only when this transaction owns the store.
              // Evaluate the write guard after waiting for earlier tabs.
              try {
                throwIfAborted(signal);
                update?.(store);
              } catch (error) {
                reject(error);
                abortTransaction();
              }
            };
            transaction.oncomplete = () => resolve(read.result);
            transaction.onabort = () =>
              reject(
                transaction.error ??
                  new DOMException(
                    "Offline session storage was aborted.",
                    "AbortError"
                  )
              );
          }),
          signal
        );
      } finally {
        signal.removeEventListener("abort", abortTransaction);
      }
    } finally {
      database.close();
    }
  } finally {
    clearTimeout(timeout);
  }
}

export async function readOfflineSessionState(): Promise<OfflineSessionState | null> {
  try {
    const state = await accessOfflineSessionState();
    if (
      typeof state === "object" &&
      state !== null &&
      "isAuthenticated" in state &&
      typeof state.isAuthenticated === "boolean"
    ) {
      return { isAuthenticated: state.isAuthenticated };
    }
  } catch {
    // An unavailable store provides no service-worker session authority.
  }

  return null;
}

export async function writeOfflineSessionState(
  isAuthenticated: boolean,
  isCurrent: () => boolean = () => true,
  signal?: AbortSignal
): Promise<void> {
  await accessOfflineSessionState((store) => {
    if (isCurrent()) {
      const state: OfflineSessionState = { isAuthenticated };
      store.put(state, OFFLINE_SESSION_STATE_KEY);
    }
  }, signal);
}
