// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  MembershipContext,
  MembershipUiAuthorization,
  UiAuthorizationContext,
} from "@/types/api";

export const testMembershipId = "0193c0c4-9c00-7000-8000-000000000001";
export const testResourceId = "0193c0c4-9c00-7000-8000-000000000002";

export function selectedMembershipContext(
  employeeId?: string
): MembershipContext {
  return {
    preference: "ask",
    memberships: [
      {
        membership_id: testMembershipId,
        tenant_name: "Synthetic tenant",
        status: "active",
        selected: true,
        ...(employeeId && { employee_id: employeeId }),
      },
    ],
  };
}

export function authorizationContext(): UiAuthorizationContext {
  const now = Math.floor(Date.now() / 1000) * 1000;
  return {
    membership_id: testMembershipId,
    checked_at: new Date(now).toISOString().replace(".000Z", "Z"),
    expires_at: new Date(now + 30_000).toISOString().replace(".000Z", "Z"),
  };
}

export function membershipAuthorization(
  collections: Partial<MembershipUiAuthorization["collections"]>
): MembershipUiAuthorization {
  return {
    context: authorizationContext(),
    collections: {
      customers: "none",
      sites: "none",
      employees: "none",
      establishments: "none",
      activity_logs: "none",
      ...collections,
    },
    targetless_actions: [],
    administration: {
      read: "none",
      assign_permission: "none",
      assign_role: "none",
      assign_scope: "none",
      revoke: "none",
    },
  };
}
