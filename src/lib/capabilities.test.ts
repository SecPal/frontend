// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { getMembershipCapabilities, getUserCapabilities } from "./capabilities";

describe("getUserCapabilities", () => {
  it("keeps a legacy scope flag in self-service without opening establishments", () => {
    const capabilities = getUserCapabilities({
      id: "1",
      name: "Scope User",
      email: "scope.user@secpal.dev",
      roles: [],
      permissions: [],
    });

    expect(capabilities.home).toBe(true);
    expect(capabilities.profile).toBe(true);
    expect(capabilities.settings).toBe(true);
    expect(capabilities.organization).toBe(false);
    expect(capabilities.customers).toBe(false);
    expect(capabilities.sites).toBe(false);
    expect(capabilities.employees).toBe(false);
    expect(capabilities.activityLogs).toBe(false);
    expect(capabilities.actions.customers.create).toBe(false);
    expect(capabilities.actions.sites.update).toBe(false);
    expect(capabilities.actions.employees.create).toBe(false);
  });

  it("enables management areas from explicit permissions and org scopes", () => {
    const capabilities = getUserCapabilities({
      id: "1",
      name: "Scoped Manager",
      email: "scoped.manager@secpal.dev",
      roles: [],
      permissions: [
        "customers.read",
        "customers.create",
        "sites.read",
        "sites.delete",
        "employees.read",
        "employees.terminate",
      ],
    });

    expect(capabilities.organization).toBe(false);
    expect(capabilities.customers).toBe(true);
    expect(capabilities.sites).toBe(true);
    expect(capabilities.employees).toBe(false);
    expect(capabilities.actions.customers.create).toBe(true);
    expect(capabilities.actions.sites.delete).toBe(true);
    expect(capabilities.actions.employees.delete).toBe(false);
  });

  it("enables customer and site features from explicit permissions", () => {
    const capabilities = getUserCapabilities({
      id: "1",
      name: "Customer User",
      email: "customer.user@secpal.dev",
      roles: [],
      permissions: ["customers.read", "sites.read"],
    });

    expect(capabilities.customers).toBe(true);
    expect(capabilities.sites).toBe(true);
    expect(capabilities.organization).toBe(false);
    expect(capabilities.employees).toBe(false);
    expect(capabilities.actions.customers.create).toBe(false);
    expect(capabilities.actions.sites.create).toBe(false);
  });

  it("does not leak the site feature from customer-only read access", () => {
    const capabilities = getUserCapabilities({
      id: "1",
      name: "Customer Reader",
      email: "customer.reader@secpal.dev",
      roles: [],
      permissions: ["customers.read"],
    });

    expect(capabilities.customers).toBe(true);
    expect(capabilities.sites).toBe(false);
  });

  it("does not unlock customer or site features from assignment mutation permissions alone", () => {
    const capabilities = getUserCapabilities({
      id: "1",
      name: "Assignment Operator",
      email: "assignment.operator@secpal.dev",
      roles: [],
      permissions: ["assignments.create"],
    });

    expect(capabilities.customers).toBe(false);
    expect(capabilities.sites).toBe(false);
  });

  it("enables customer and site features from backend scoped-access flags", () => {
    const capabilities = getUserCapabilities({
      id: "1",
      name: "Scoped Access User",
      email: "scoped.access@secpal.dev",
      roles: [],
      permissions: [],
      hasCustomerAccess: true,
      hasSiteAccess: true,
    });

    expect(capabilities.customers).toBe(true);
    expect(capabilities.sites).toBe(true);
    expect(capabilities.actions.customers.create).toBe(false);
    expect(capabilities.actions.sites.delete).toBe(false);
  });

  it("grants action capabilities from explicit action permissions", () => {
    const capabilities = getUserCapabilities({
      id: "1",
      name: "Action User",
      email: "action.user@secpal.dev",
      roles: [],
      permissions: ["customers.create", "sites.update"],
    });

    expect(capabilities.actions.customers.create).toBe(true);
    expect(capabilities.actions.customers.update).toBe(false);
    expect(capabilities.actions.customers.delete).toBe(false);
    expect(capabilities.actions.sites.create).toBe(false);
    expect(capabilities.actions.sites.update).toBe(true);
    expect(capabilities.actions.sites.delete).toBe(false);
  });
});

describe("establishment access in the active membership", () => {
  it.each(["none", "scoped", "tenant"] as const)(
    "uses %s server collection coverage",
    (establishments) => {
      const capabilities = getMembershipCapabilities(
        true,
        {
          context: {
            membership_id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
            checked_at: "2026-03-01T10:00:00Z",
            expires_at: "2026-03-01T10:00:20Z",
          },
          collections: {
            customers: "none",
            sites: "none",
            employees: "none",
            establishments,
            activity_logs: "none",
          },
          targetless_actions: [],
          administration: {
            read: "none",
            assign_permission: "none",
            assign_role: "none",
            assign_scope: "none",
            revoke: "none",
          },
        },
        null
      );
      expect(capabilities.organization).toBe(establishments !== "none");
    }
  );
});
