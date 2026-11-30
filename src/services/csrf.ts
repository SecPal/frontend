// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildApiUrl } from "../config";
import { detectLocale } from "../i18n";
import { authLifecycle } from "../lib/authLifecycle";
import { sessionEvents, isOnline } from "./sessionEvents";

// These endpoints back the collection, record and action hints in the UI
// projection. Independent lookups and subresources have their own policies.
const projectedResourcePath =
  /^(?:customers|sites|employees|establishments|activity-logs)(?:\/[^/]+)?\/?$/;
const projectedActionPath =
  /^(?:customers\/[^/]+\/transactional-edit|memberships\/[^/]+\/access-assignments(?:\/[^/]+)?|onboarding-review\/employees\/[^/]+\/confirm|invitations)\/?$/;

/**
 * Custom error class for CSRF-related errors
 */
export class CsrfError extends Error {
  constructor(
    message: string,
    public status?: number
  ) {
    super(message);
    this.name = "CsrfError";
  }
}

/**
 * Fetch CSRF token from Laravel Sanctum
 * This should be called before making state-changing requests (POST, PUT, PATCH, DELETE).
 * Laravel will set the XSRF-TOKEN cookie which will be automatically included by fetchWithCsrf.
 *
 * Note: Safe methods (GET, HEAD, OPTIONS) don't require CSRF protection.
 *
 * @throws {CsrfError} If CSRF token fetch fails
 */
export async function fetchCsrfToken(signal?: AbortSignal): Promise<void> {
  try {
    const headers = new Headers();
    applyAcceptLanguageHeader(headers);

    const response = await fetch(buildApiUrl("/sanctum/csrf-cookie"), {
      credentials: "include",
      signal,
      headers,
    });

    if (!response.ok) {
      throw new CsrfError("Failed to fetch CSRF token", response.status);
    }
  } catch (error) {
    if (error instanceof CsrfError) {
      throw error;
    }
    throw new CsrfError("Failed to fetch CSRF token");
  }
}

/**
 * Get CSRF token from XSRF-TOKEN cookie
 * Laravel sets this cookie when calling /sanctum/csrf-cookie
 *
 * @returns CSRF token or null if not found
 */
export function getCsrfTokenFromCookie(): string | null {
  const cookies = document.cookie.split(";");

  for (const cookie of cookies) {
    const trimmed = cookie.trim();
    if (trimmed.startsWith("XSRF-TOKEN=")) {
      const value = trimmed.substring("XSRF-TOKEN=".length);
      if (!value) {
        return null;
      }

      try {
        const decoded = decodeURIComponent(value);
        // Basic validation: tokens should be alphanumeric with possible special chars (Base64/URL-safe)
        if (decoded && /^[A-Za-z0-9+/=_-]+$/.test(decoded)) {
          return decoded;
        }
      } catch {
        // decodeURIComponent throws URIError for malformed sequences
        return null;
      }
    }
  }

  return null;
}

/**
 * HTTP methods that require CSRF protection
 */
const CSRF_REQUIRED_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

function applyAcceptLanguageHeader(headers: Headers): void {
  if (headers.has("Accept-Language")) {
    return;
  }

  headers.set("Accept-Language", detectLocale());
}

/**
 * Central API fetch wrapper with automatic session handling.
 *
 * Features:
 * - Automatically includes `credentials: "include"` for cookie-based auth
 * - Adds X-XSRF-TOKEN header for state-changing methods (POST, PUT, PATCH, DELETE)
 * - Emits `session:expired` event on 401 responses (when online) for auto-logout
 * - Retries on 419 (CSRF token mismatch) with refreshed token
 *
 * For PWA offline-first behavior:
 * - 401 when online → session expired, emit event → auto-logout
 * - 401 when offline → might be from stale cache, don't trigger logout
 *
 * @param url - Request URL
 * @param options - Fetch options
 * @returns Response
 * @throws {CsrfError} If CSRF token refresh fails after 419
 *
 * @example
 * ```ts
 * // GET request (no CSRF token needed)
 * const response = await apiFetch(buildApiUrl("/v1/me"));
 *
 * // POST request (CSRF token added automatically)
 * const response = await apiFetch(buildApiUrl("/v1/organizational-units"), {
 *   method: "POST",
 *   headers: { "Content-Type": "application/json" },
 *   body: JSON.stringify(data),
 * });
 * ```
 */
export async function apiFetch(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const generation = authLifecycle.browserSessionGeneration();
  if (generation?.startsWith("pending:")) {
    const requestUrl = new URL(url, window.location.href);
    const authUrl = new URL(buildApiUrl("/v1/auth/"), window.location.href);
    if (
      requestUrl.origin !== authUrl.origin ||
      !requestUrl.pathname.startsWith(authUrl.pathname)
    ) {
      throw new DOMException("Browser session is changing.", "AbortError");
    }
  }
  const assertSessionGeneration = () => {
    if (authLifecycle.browserSessionGeneration() !== generation) {
      throw new DOMException(
        "Browser session changed during request.",
        "AbortError"
      );
    }
  };
  const observeAuthorizationResponse = (response: Response) => {
    if (!isOnline()) {
      return;
    }
    if (response.status === 401) {
      sessionEvents.emit("session:expired");
      return;
    }
    if (response.status === 403) {
      const base = new URL(buildApiUrl("/v1/"), window.location.href);
      const request = new URL(url, window.location.href);
      const path = request.pathname.slice(base.pathname.length);
      if (
        request.origin === base.origin &&
        request.pathname.startsWith(base.pathname) &&
        (projectedResourcePath.test(path) || projectedActionPath.test(path))
      ) {
        sessionEvents.emit("session:authorization-denied");
      }
    }
  };
  const method = (options.method ?? "GET").toUpperCase();
  const needsCsrf = CSRF_REQUIRED_METHODS.includes(method);

  const headers = new Headers(options.headers);
  applyAcceptLanguageHeader(headers);

  // Only add CSRF token for state-changing methods
  if (needsCsrf) {
    let csrfToken = getCsrfTokenFromCookie();
    const requestOrigin = new URL(url, window.location.href).origin;

    if (requestOrigin !== window.location.origin && !csrfToken) {
      try {
        await fetchCsrfToken(options.signal ?? undefined);
        csrfToken = getCsrfTokenFromCookie();
      } catch {
        // The explicit error below describes the browser-side requirement.
      }

      if (!csrfToken) {
        throw new CsrfError(
          "Cross-origin state-changing requests require an accessible CSRF token."
        );
      }
    }

    if (csrfToken) {
      headers.set("X-XSRF-TOKEN", csrfToken);
    }
  }

  assertSessionGeneration();
  const response = await fetch(url, {
    ...options,
    cache: options.cache ?? "no-store",
    credentials: "include",
    headers,
  });

  assertSessionGeneration();

  observeAuthorizationResponse(response);

  // Retry on CSRF token mismatch (only for methods that send CSRF)
  if (response.status === 419 && needsCsrf) {
    try {
      await fetchCsrfToken(options.signal ?? undefined);
    } catch (error) {
      if (error instanceof CsrfError) {
        throw new CsrfError(
          `Failed to refresh CSRF token after 419 response: ${error.message}`,
          error.status
        );
      }
      throw error;
    }

    // Retry with refreshed token
    const newCsrfToken = getCsrfTokenFromCookie();
    const newHeaders = new Headers(options.headers);
    applyAcceptLanguageHeader(newHeaders);
    if (newCsrfToken) {
      newHeaders.set("X-XSRF-TOKEN", newCsrfToken);
    }

    assertSessionGeneration();
    const retry = await fetch(url, {
      ...options,
      cache: options.cache ?? "no-store",
      credentials: "include",
      headers: newHeaders,
    });
    assertSessionGeneration();
    observeAuthorizationResponse(retry);
    return retry;
  }

  return response;
}

/**
 * @deprecated Use `apiFetch()` instead. This alias is kept for backward compatibility.
 *
 * Fetch with CSRF token handling (legacy name).
 * Now delegates to `apiFetch()` which handles both GET and state-changing methods.
 */
export const fetchWithCsrf = apiFetch;
