// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  CompletedLoginResponse,
  GlobalIdentity,
  LoginMfaChallengeResponse,
  MembershipContext,
  MembershipPreference,
  MembershipSummary,
  MfaVerificationCodeRequest,
  PasskeyAuthenticationChallengeResponse,
  PasskeyAuthenticationVerificationRequest,
  PasskeyLoginResponse,
  SelectMembershipRequest,
  SessionLoginResponse,
  UpdateMembershipPreferenceRequest,
} from "@/types/api";
import { ApiBaseUrlConfigurationError, buildApiUrl } from "../config";
import { isAndroidSurface } from "../platform/appSurface";
import { AuthApiError } from "./AuthApiError";
import { createAuthApiError, parseJsonResponse } from "./authApiShared";
import { fetchCsrfToken, apiFetch } from "./csrf";

interface LoginCredentials {
  email: string;
  password: string;
  device_name?: string;
}

export type BrowserLoginResponse =
  SessionLoginResponse | LoginMfaChallengeResponse;

export { AuthApiError } from "./AuthApiError";

/**
 * Login with email and password
 * @throws {AuthApiError} If login fails
 */
export async function login(
  credentials: LoginCredentials,
  signal?: AbortSignal
): Promise<BrowserLoginResponse> {
  // Fetch CSRF token before login
  await fetchCsrfToken(signal);

  // Use SPA login endpoint (session-based, not token-based)
  const response = await apiFetch(buildApiUrl("/v1/auth/login"), {
    method: "POST",
    cache: "no-store",
    signal,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      email: credentials.email,
      password: credentials.password,
    }),
  });

  if (!response.ok) {
    throw await createAuthApiError(response, "Login failed");
  }

  return parseJsonResponse<BrowserLoginResponse>(response, "Login failed");
}

export async function verifyMfaChallenge(
  challengeId: string,
  payload: MfaVerificationCodeRequest,
  signal?: AbortSignal
): Promise<CompletedLoginResponse> {
  await fetchCsrfToken(signal);

  const response = await apiFetch(
    buildApiUrl(`/v1/auth/mfa-challenges/${challengeId}/verify`),
    {
      method: "POST",
      cache: "no-store",
      signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  if (!response.ok) {
    throw await createAuthApiError(response, "MFA verification failed");
  }

  return parseJsonResponse<CompletedLoginResponse>(
    response,
    "MFA verification failed"
  );
}

export async function startPasskeyAuthenticationChallenge(): Promise<PasskeyAuthenticationChallengeResponse> {
  await fetchCsrfToken();

  const response = await apiFetch(buildApiUrl("/v1/auth/passkeys/challenges"), {
    method: "POST",
    cache: "no-store",
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw await createAuthApiError(response, "Passkey challenge start failed");
  }

  return parseJsonResponse<PasskeyAuthenticationChallengeResponse>(
    response,
    "Passkey challenge start failed"
  );
}

export async function verifyPasskeyAuthenticationChallenge(
  challengeId: string,
  payload: PasskeyAuthenticationVerificationRequest,
  signal?: AbortSignal
): Promise<PasskeyLoginResponse> {
  await fetchCsrfToken(signal);

  const response = await apiFetch(
    buildApiUrl(`/v1/auth/passkeys/challenges/${challengeId}/verify`),
    {
      method: "POST",
      cache: "no-store",
      signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  if (!response.ok) {
    throw await createAuthApiError(response, "Passkey verification failed");
  }

  return parseJsonResponse<PasskeyLoginResponse>(
    response,
    "Passkey verification failed"
  );
}

/**
 * Logout - end current session using the canonical auth endpoint
 * @throws {AuthApiError} If logout fails
 */
export async function logout(signal?: AbortSignal): Promise<void> {
  const response = await apiFetch(buildApiUrl("/v1/auth/logout"), {
    method: "POST",
    cache: "no-store",
    signal,
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw await createAuthApiError(response, "Logout failed", "Logout failed");
  }
}

/**
 * Logout all devices - revoke all tokens
 * @throws {AuthApiError} If logout fails
 */
export async function logoutAll(signal?: AbortSignal): Promise<void> {
  const response = await apiFetch(buildApiUrl("/v1/auth/logout-all"), {
    method: "POST",
    cache: "no-store",
    signal,
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw await createAuthApiError(
      response,
      "Logout all devices failed",
      "Logout all devices failed"
    );
  }
}

/**
 * Fetch the currently authenticated user for bootstrap revalidation.
 * @throws {AuthApiError} If the session is invalid or the request fails
 */
export async function getCurrentUser(): Promise<GlobalIdentity> {
  let response: Response;
  try {
    response = await apiFetch(buildApiUrl("/v1/me"), {
      method: "GET",
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
    });
  } catch (error) {
    if (error instanceof ApiBaseUrlConfigurationError) {
      throw error;
    }

    const message =
      error instanceof Error
        ? `Current user fetch failed: ${error.message}`
        : "Current user fetch failed";
    throw new AuthApiError(message, undefined, undefined, "NETWORK_ERROR");
  }

  if (!response.ok) {
    throw await createAuthApiError(response, "Current user fetch failed");
  }

  return parseJsonResponse<GlobalIdentity>(
    response,
    "Current user fetch failed"
  );
}

const canonicalIdentifier =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isMembershipSummary(value: unknown): value is MembershipSummary {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  return (
    "membership_id" in value &&
    typeof value.membership_id === "string" &&
    canonicalIdentifier.test(value.membership_id) &&
    "tenant_name" in value &&
    typeof value.tenant_name === "string" &&
    value.tenant_name.length > 0 &&
    "status" in value &&
    (value.status === "active" || value.status === "planned") &&
    "selected" in value &&
    typeof value.selected === "boolean" &&
    (!value.selected || value.status === "active") &&
    (!("employee_id" in value) ||
      (typeof value.employee_id === "string" &&
        canonicalIdentifier.test(value.employee_id)))
  );
}

function isMembershipContext(value: unknown): value is MembershipContext {
  if (
    typeof value !== "object" ||
    value === null ||
    !("preference" in value) ||
    (value.preference !== "ask" && value.preference !== "resume_last") ||
    !("memberships" in value) ||
    !Array.isArray(value.memberships) ||
    !value.memberships.every(isMembershipSummary)
  ) {
    return false;
  }

  const ids = new Set(
    value.memberships.map(({ membership_id }) => membership_id)
  );
  const active = value.memberships.filter(({ status }) => status === "active");
  const selected = active.filter((membership) => membership.selected);

  return (
    ids.size === value.memberships.length &&
    selected.length <= 1 &&
    (active.length !== 1 || selected.length === 1)
  );
}

export function readBrowserIdentity(value: unknown): GlobalIdentity {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !canonicalIdentifier.test(value.id) ||
    !("name" in value) ||
    typeof value.name !== "string" ||
    !("email" in value) ||
    typeof value.email !== "string"
  ) {
    throw new AuthApiError("Invalid browser identity");
  }

  return {
    id: value.id,
    name: value.name,
    email: value.email,
    emailVerified: "emailVerified" in value && value.emailVerified === true,
  };
}

function invalidMembershipContext(): AuthApiError {
  return new AuthApiError(
    "Invalid membership context",
    undefined,
    undefined,
    "INVALID_MEMBERSHIP_CONTEXT"
  );
}

export function readMembershipContext(value: unknown): MembershipContext {
  if (!isMembershipContext(value)) {
    throw invalidMembershipContext();
  }
  return value;
}

export function readSignInMembershipContext(value: unknown): MembershipContext {
  const context = readMembershipContext(value);
  if (
    context.preference === "ask" &&
    context.memberships.filter(({ status }) => status === "active").length >
      1 &&
    context.memberships.some(({ selected }) => selected)
  ) {
    throw invalidMembershipContext();
  }

  return context;
}

async function requestMembershipContext(
  options: RequestInit
): Promise<MembershipContext> {
  if (isAndroidSurface) throw invalidMembershipContext();
  const response = await apiFetch(buildApiUrl("/v1/auth/membership-context"), {
    ...options,
    cache: "no-store",
  });
  const message = "Membership context request failed";
  if (!response.ok) {
    throw await createAuthApiError(response, message);
  }

  return readMembershipContext(
    await parseJsonResponse<unknown>(response, message)
  );
}

export function getMembershipContext(
  signal?: AbortSignal
): Promise<MembershipContext> {
  return requestMembershipContext({
    method: "GET",
    signal,
    headers: { Accept: "application/json" },
  });
}

export function selectBrowserMembership(
  membershipId: string,
  signal?: AbortSignal
): Promise<MembershipContext> {
  const body: SelectMembershipRequest = { membership_id: membershipId };
  return requestMembershipContext({
    method: "PUT",
    signal,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function updateMembershipPreference(
  preference: MembershipPreference,
  signal?: AbortSignal
): Promise<void> {
  if (isAndroidSurface) throw invalidMembershipContext();
  const body: UpdateMembershipPreferenceRequest = { preference };
  const response = await apiFetch(buildApiUrl("/v1/me/membership-preference"), {
    method: "PUT",
    signal,
    cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw await createAuthApiError(
      response,
      "Membership preference update failed"
    );
  }
}
