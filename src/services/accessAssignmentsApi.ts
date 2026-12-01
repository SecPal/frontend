// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  AccessAssignment,
  AccessAssignmentList,
  AccessAssignmentListEntry,
  AccessGrant,
  AccessRecipient,
  AccessRecipientPage,
} from "@/types/api";
import { buildApiUrl } from "../config";
import { isCanonicalApiTimestamp } from "../lib/dateUtils";
import { isAndroidSurface } from "../platform/appSurface";
import { AuthApiError } from "./AuthApiError";
import { createAuthApiError, parseJsonResponse } from "./authApiShared";
import { apiFetch } from "./csrf";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requestError = "Access assignment request failed";

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function assignmentsPath(membershipId: string): string {
  if (!isIdentifier(membershipId)) {
    throw new AuthApiError("Invalid membership identifier");
  }

  return `/v1/memberships/${membershipId}/access-assignments`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScope(value: unknown): value is AccessGrant["scopes"][number] {
  if (!isObject(value)) return false;

  if (value.kind === "tenant" || value.kind === "linked_employee") {
    return value.target_id === undefined;
  }

  return (
    (value.kind === "establishment" ||
      value.kind === "customer" ||
      value.kind === "site" ||
      value.kind === "recipient_membership") &&
    isIdentifier(value.target_id)
  );
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !isCanonicalApiTimestamp(value)) {
    return false;
  }

  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().replace(".000Z", "Z") === value
  );
}

function isAssignment(value: unknown): value is AccessAssignment {
  if (
    !isObject(value) ||
    !isIdentifier(value.id) ||
    (value.revoked_at !== null && !isTimestamp(value.revoked_at)) ||
    !isObject(value.grant)
  ) {
    return false;
  }

  const { right, scopes, valid_from: start, valid_until: end } = value.grant;
  return (
    isObject(right) &&
    (right.kind === "permission" || right.kind === "role") &&
    typeof right.name === "string" &&
    right.name.length > 0 &&
    right.name.length <= 255 &&
    Array.isArray(scopes) &&
    scopes.length > 0 &&
    scopes.every(isScope) &&
    isTimestamp(start) &&
    (end === null || (isTimestamp(end) && start < end))
  );
}

function isAssignmentList(value: unknown): value is AccessAssignmentList {
  return (
    isObject(value) &&
    Array.isArray(value.data) &&
    value.data.every(
      (entry: unknown) =>
        isObject(entry) &&
        typeof entry.revocable === "boolean" &&
        isAssignment(entry)
    )
  );
}

function isRecipient(value: unknown): value is AccessRecipient {
  return (
    isObject(value) &&
    Object.keys(value).length === 3 &&
    isIdentifier(value.membership_id) &&
    (value.display_name === null ||
      (typeof value.display_name === "string" &&
        value.display_name.length > 0 &&
        !value.display_name.includes("@"))) &&
    (value.status === "active" ||
      value.status === "planned" ||
      value.status === "suspended")
  );
}

function isRecipientPage(value: unknown): value is AccessRecipientPage {
  if (
    !isObject(value) ||
    Object.keys(value).length !== 3 ||
    !isIdentifier(value.active_membership_id) ||
    !Array.isArray(value.data) ||
    value.data.length > 25 ||
    !value.data.every(isRecipient)
  ) {
    return false;
  }

  const ids = value.data.map(({ membership_id }) => membership_id);
  return (
    new Set(ids).size === ids.length &&
    (value.next_cursor === null ||
      (isIdentifier(value.next_cursor) &&
        value.next_cursor === ids[ids.length - 1]))
  );
}

async function request(path: string, options: RequestInit): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const response = await apiFetch(buildApiUrl(path), {
    ...options,
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    throw await createAuthApiError(response, requestError);
  }
  return response;
}

export async function listAccessRecipients(
  activeMembershipId: string,
  query: { search?: string; after?: string },
  signal: AbortSignal
): Promise<AccessRecipientPage> {
  if (isAndroidSurface) throw new AuthApiError("Access recipients unavailable");
  const parameters = new URLSearchParams();
  if (query.search) parameters.set("search", query.search);
  if (query.after) parameters.set("after", query.after);
  const response = await request(
    `/v1/access-administration/recipients?${parameters}`,
    { signal }
  );
  const value = await parseJsonResponse<unknown>(response, requestError);
  if (
    !isRecipientPage(value) ||
    value.active_membership_id !== activeMembershipId
  ) {
    throw new AuthApiError("Invalid access recipient context");
  }

  return value;
}

export async function listAccessAssignments(
  membershipId: string,
  signal: AbortSignal
): Promise<AccessAssignmentListEntry[]> {
  const response = await request(assignmentsPath(membershipId), { signal });
  const value = await parseJsonResponse<unknown>(response, requestError);
  if (!isAssignmentList(value)) {
    throw new AuthApiError("Invalid access assignment response");
  }

  return value.data;
}

export async function createAccessAssignment(
  membershipId: string,
  grant: AccessGrant,
  signal: AbortSignal
): Promise<AccessAssignment> {
  const response = await request(assignmentsPath(membershipId), {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(grant),
  });
  const value = await parseJsonResponse<unknown>(response, requestError);
  if (!isAssignment(value)) {
    throw new AuthApiError("Invalid access assignment response");
  }

  return value;
}

export async function revokeAccessAssignment(
  membershipId: string,
  assignmentId: string,
  signal: AbortSignal
): Promise<void> {
  if (!isIdentifier(assignmentId)) {
    throw new AuthApiError("Invalid access assignment identifier");
  }

  await request(`${assignmentsPath(membershipId)}/${assignmentId}`, {
    method: "DELETE",
    signal,
  });
}
