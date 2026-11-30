// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildApiUrl } from "@/config";
import { authLifecycle } from "@/lib/authLifecycle";
import { isIdentityOperationId } from "@/lib/identityLink";
import { isCanonicalApiTimestamp } from "@/lib/dateUtils";
import type { components } from "@/types/api/openapi.generated";
import { AuthApiError } from "./AuthApiError";
import { parseJsonResponse } from "./authApiShared";
import { apiFetch, fetchCsrfToken } from "./csrf";

type Schema = components["schemas"];

type OperationPath =
  | "password-reset-requests"
  | "email/verifications"
  | "email-change-requests"
  | "invitations";

function operationPath(
  resource: OperationPath,
  operationId: string,
  action: "consume" | "accept" | "register"
): string {
  if (!isIdentityOperationId(operationId)) {
    throw new AuthApiError("This operation is unavailable.");
  }
  return `/v1/auth/${resource}/${operationId}/${action}`;
}

async function post(
  path: string,
  expectedStatus: number,
  signal: AbortSignal,
  mode: "authenticated" | "csrf" | "anonymous",
  body?: object
): Promise<Response> {
  const url = buildApiUrl(path);
  const headers = new Headers({ Accept: "application/json" });
  if (body) headers.set("Content-Type", "application/json");
  const options: RequestInit = {
    method: "POST",
    body: body && JSON.stringify(body),
    headers,
    signal,
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
  };

  const ownsCredential =
    mode === "authenticated"
      ? authLifecycle.observeAuthenticatedGeneration()
      : undefined;
  if (mode !== "anonymous") await fetchCsrfToken(signal);
  if (ownsCredential && !ownsCredential()) {
    throw new DOMException("Browser credential changed.", "AbortError");
  }
  const response =
    mode !== "anonymous"
      ? await apiFetch(url, options)
      : await fetch(url, { ...options, credentials: "omit" });
  if (ownsCredential && !ownsCredential()) {
    throw new DOMException("Browser credential changed.", "AbortError");
  }

  if (response.status !== expectedStatus) {
    throw new AuthApiError(
      "This operation is unavailable.",
      undefined,
      response.status
    );
  }
  return response;
}

async function accepted(
  path: string,
  body: object,
  signal: AbortSignal,
  mode: "authenticated" | "csrf" = "authenticated"
): Promise<void> {
  const response = await post(path, 202, signal, mode, body);
  const result = await parseJsonResponse<Schema["IdentityRequestAccepted"]>(
    response,
    "Identity request failed"
  );
  if (
    result?.message !== "Request accepted." ||
    Object.keys(result).length !== 1
  ) {
    throw new AuthApiError("This operation is unavailable.");
  }
}

export function requestPasswordReset(
  body: Schema["StartIdentityEmailOperation"],
  signal: AbortSignal
): Promise<void> {
  // Sanctum requires CSRF for browser requests to this public start route.
  return accepted("/v1/auth/password-reset-requests", body, signal, "csrf");
}

export function issueInvitation(
  body: Schema["InviteMemberRequest"],
  signal: AbortSignal
): Promise<void> {
  return accepted("/v1/invitations", body, signal);
}

export function requestEmailChange(
  body: Schema["EmailChangeRequest"],
  signal: AbortSignal
): Promise<void> {
  return accepted("/v1/me/email-change-requests", body, signal);
}

export async function prepareEmailChangePasskey(
  signal: AbortSignal
): Promise<Schema["EmailChangePasskeyChallenge"]> {
  const response = await post(
    "/v1/me/email-change-requests/passkey-challenge",
    201,
    signal,
    "authenticated"
  );
  const result = await parseJsonResponse<Schema["EmailChangePasskeyChallenge"]>(
    response,
    "Email change passkey challenge failed"
  );
  if (
    typeof result?.challenge_id !== "string" ||
    !isIdentityOperationId(result.challenge_id) ||
    typeof result.expires_at !== "string" ||
    !isCanonicalApiTimestamp(result.expires_at) ||
    typeof result.public_key?.challenge !== "string" ||
    !result.public_key.challenge ||
    typeof result.public_key.rp_id !== "string" ||
    !result.public_key.rp_id ||
    !Number.isFinite(result.public_key.timeout) ||
    result.public_key.timeout <= 0 ||
    result.public_key.user_verification !== "required"
  ) {
    throw new AuthApiError("This operation is unavailable.");
  }
  return result;
}

export async function resetPassword(
  operationId: string,
  body: Schema["ResetPasswordRequest"],
  signal: AbortSignal
): Promise<void> {
  await post(
    operationPath("password-reset-requests", operationId, "consume"),
    204,
    signal,
    "anonymous",
    body
  );
}

export async function confirmEmail(
  kind: "verification" | "change",
  operationId: string,
  body: Schema["ConsumeIdentityOperation"],
  signal: AbortSignal
): Promise<void> {
  await post(
    operationPath(
      kind === "verification" ? "email/verifications" : "email-change-requests",
      operationId,
      "consume"
    ),
    204,
    signal,
    "anonymous",
    body
  );
}

export async function acceptInvitation(
  operationId: string,
  body: Schema["AcceptInvitedIdentityRequest"],
  signal: AbortSignal
): Promise<void> {
  await post(
    operationPath("invitations", operationId, "accept"),
    204,
    signal,
    "authenticated",
    body
  );
}

export async function registerInvitedIdentity(
  operationId: string,
  body: Schema["RegisterInvitedIdentityRequest"],
  signal: AbortSignal
): Promise<void> {
  await post(
    operationPath("invitations", operationId, "register"),
    204,
    signal,
    "anonymous",
    body
  );
}
