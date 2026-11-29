// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

export const OFFLINE_SESSION_CACHE_NAME = "auth-session-state";
export const OFFLINE_SESSION_STATE_PATH = "/__session-state__";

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

function canUseSessionCache(): boolean {
  return "caches" in globalThis && "location" in globalThis;
}

function getOfflineSessionStateUrl(): string {
  return new URL(
    OFFLINE_SESSION_STATE_PATH,
    globalThis.location.origin
  ).toString();
}

async function openOfflineSessionCache(): Promise<Cache | null> {
  if (!canUseSessionCache()) {
    return null;
  }

  return caches.open(OFFLINE_SESSION_CACHE_NAME);
}

export async function readOfflineSessionState(): Promise<OfflineSessionState | null> {
  const cache = await openOfflineSessionCache();

  if (!cache) {
    return null;
  }

  const response = await cache.match(getOfflineSessionStateUrl());

  if (!response) {
    return null;
  }

  try {
    const parsed: unknown = await response.json();

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as Record<string, unknown>).isAuthenticated !== "boolean"
    ) {
      await cache.delete(getOfflineSessionStateUrl());
      return null;
    }

    return {
      isAuthenticated: (parsed as Record<string, unknown>)
        .isAuthenticated as boolean,
    };
  } catch {
    await cache.delete(getOfflineSessionStateUrl());
    return null;
  }
}

export async function writeOfflineSessionState(
  isAuthenticated: boolean,
  isCurrent: () => boolean = () => true
): Promise<void> {
  const write = async () => {
    const cache = await openOfflineSessionCache();

    if (!cache || !isCurrent()) {
      return;
    }

    const state: OfflineSessionState = { isAuthenticated };

    await cache.put(
      getOfflineSessionStateUrl(),
      new Response(JSON.stringify(state), {
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
        },
      })
    );
  };

  // Serialize cache writes so a previous tab cannot publish its old state
  // after the new transition has invalidated it.
  if (globalThis.navigator?.locks) {
    await navigator.locks.request(
      OFFLINE_SESSION_CACHE_NAME,
      { mode: "exclusive" },
      write
    );
  } else {
    await write();
  }
}
