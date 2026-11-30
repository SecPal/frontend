// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface IdentityLink {
  operationId: string;
  token: string;
}

export const identityLinkRoutes = {
  "/reset-password": "reset",
  "/verify-email": "verify",
  "/verify-email-change": "email-change",
  "/invitations/accept": "invitation",
} as const;

export type IdentityLinkKind =
  (typeof identityLinkRoutes)[keyof typeof identityLinkRoutes];

export function isIdentityLinkRoute(pathname: string): boolean {
  return Object.prototype.hasOwnProperty.call(identityLinkRoutes, pathname);
}

export function isIdentityPublicRoute(pathname: string): boolean {
  return pathname === "/forgot-password" || isIdentityLinkRoute(pathname);
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isIdentityOperationId(value: string): boolean {
  return uuid.test(value);
}

export function readIdentityLink(fragment: string): IdentityLink | null {
  if (!fragment.startsWith("#")) return null;

  const fields = new URLSearchParams(fragment.slice(1));
  const id = fields.get("operationId");
  const token = fields.get("token");
  if (fields.size !== 2 || !id || !isIdentityOperationId(id) || !token) {
    return null;
  }

  return { operationId: id.toLowerCase(), token };
}
