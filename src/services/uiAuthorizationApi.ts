// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  MembershipUiAuthorization,
  ResourceUiAuthorization,
  UiAuthorizationContext,
  UiResourceAction,
  UiResourceKind,
  UiTargetlessAction,
} from "@/types/api";
import { buildApiUrl } from "../config";
import { awaitAbortable, throwIfAborted } from "../lib/abortablePromise";
import { isCanonicalApiTimestamp } from "../lib/dateUtils";
import { isAndroidSurface } from "../platform/appSurface";
import { AuthApiError } from "./AuthApiError";
import { createAuthApiError, parseJsonResponse } from "./authApiShared";
import { getNativeAuthBridge, type NativeAuthBridge } from "./authTransport";
import { apiFetch } from "./csrf";

const path = "/v1/auth/membership-context/ui-authorization";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const collectionKeys = [
  "customers",
  "sites",
  "employees",
  "establishments",
  "activity_logs",
];
const administrationKeys = [
  "read",
  "assign_permission",
  "assign_role",
  "assign_scope",
  "revoke",
];
const targetlessActions: readonly UiTargetlessAction[] = [
  "customers.create",
  "sites.create",
  "employees.create",
  "memberships.invite",
];
const resourceActions: Record<UiResourceKind, readonly UiResourceAction[]> = {
  customer: ["customers.transactional_edit", "customers.delete"],
  site: ["sites.update", "sites.delete"],
  employee: ["employees.update", "employees.delete", "onboarding.confirm"],
};

function readTime(value: unknown): number | undefined {
  if (typeof value !== "string" || !isCanonicalApiTimestamp(value)) {
    return undefined;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) &&
    new Date(time).toISOString().replace(".000Z", "Z") === value
    ? time
    : undefined;
}

function exactKeys(
  value: unknown,
  keys: readonly string[]
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

function isContext(value: unknown): value is UiAuthorizationContext {
  if (
    !exactKeys(value, ["membership_id", "checked_at", "expires_at"]) ||
    typeof value.membership_id !== "string" ||
    !uuid.test(value.membership_id)
  ) {
    return false;
  }
  const checked = readTime(value.checked_at);
  const expires = readTime(value.expires_at);
  return (
    checked !== undefined &&
    expires !== undefined &&
    expires >= checked &&
    expires - checked <= 30_000
  );
}

function isCoverageMap(value: unknown, keys: readonly string[]): boolean {
  return (
    exactKeys(value, keys) &&
    keys.every(
      (key) =>
        value[key] === "none" ||
        value[key] === "scoped" ||
        value[key] === "tenant"
    )
  );
}

function isActionList(value: unknown, allowed: readonly string[]): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) => typeof item === "string" && allowed.includes(item)
    ) &&
    new Set(value).size === value.length
  );
}

function invalidProjection(): AuthApiError {
  return new AuthApiError("Invalid membership UI authorization");
}

async function requestProjection(
  url: string,
  signal: AbortSignal,
  readNative: (bridge: NativeAuthBridge) => Promise<unknown> | undefined
): Promise<unknown> {
  const payload = isAndroidSurface
    ? await requestNativeProjection(signal, readNative)
    : await requestBrowserProjection(url, signal);
  if (!exactKeys(payload, ["authorization"])) {
    throw invalidProjection();
  }
  return payload.authorization;
}

async function requestNativeProjection(
  signal: AbortSignal,
  read: (bridge: NativeAuthBridge) => Promise<unknown> | undefined
): Promise<unknown> {
  throwIfAborted(signal);
  const bridge = getNativeAuthBridge();
  const response = bridge && read(bridge);
  if (!response) {
    throw invalidProjection();
  }
  return awaitAbortable(response, signal);
}

async function requestBrowserProjection(
  url: string,
  signal: AbortSignal
): Promise<unknown> {
  const message = "Membership UI authorization request failed";
  const response = await apiFetch(buildApiUrl(url), {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw await createAuthApiError(response, message);
  }
  return parseJsonResponse<unknown>(response, message);
}

export async function getMembershipUiAuthorization(
  signal: AbortSignal
): Promise<MembershipUiAuthorization | null> {
  const projection = await requestProjection(path, signal, (bridge) =>
    bridge.getMembershipUiAuthorization?.()
  );
  if (projection === null) {
    return null;
  }
  if (
    !exactKeys(projection, [
      "context",
      "collections",
      "targetless_actions",
      "administration",
    ]) ||
    !isContext(projection.context) ||
    !isCoverageMap(projection.collections, collectionKeys) ||
    !isActionList(projection.targetless_actions, targetlessActions) ||
    !isCoverageMap(projection.administration, administrationKeys)
  ) {
    throw invalidProjection();
  }
  return projection as MembershipUiAuthorization;
}

export async function getResourceUiAuthorization(
  kind: UiResourceKind,
  id: string,
  signal: AbortSignal
): Promise<ResourceUiAuthorization | null> {
  if (!uuid.test(id)) {
    return null;
  }
  const projection = await requestProjection(
    `${path}/${kind}/${id}`,
    signal,
    (bridge) => bridge.getMembershipResourceUiAuthorization?.(kind, id)
  );
  if (projection === null) {
    return null;
  }
  if (
    !exactKeys(projection, ["context", "actions"]) ||
    !isContext(projection.context) ||
    !isActionList(projection.actions, resourceActions[kind])
  ) {
    throw invalidProjection();
  }
  return projection as ResourceUiAuthorization;
}
