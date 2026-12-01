// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  MembershipUiAuthorization,
  ResourceUiAuthorization,
} from "@/types/api";
import type { User } from "../contexts/auth-context";

const CUSTOMER_FEATURE_VIEW_PERMISSIONS = [
  "customers.read",
  "customers.*",
] as const;

const SITE_FEATURE_VIEW_PERMISSIONS = ["sites.read", "sites.*"] as const;

const ACTIVITY_LOG_FEATURE_PERMISSIONS = ["activity_log.read"] as const;

const CUSTOMER_CREATE_PERMISSIONS = [
  "customers.create",
  "customers.*",
] as const;
const CUSTOMER_UPDATE_PERMISSIONS = [
  "customers.update",
  "customers.*",
] as const;
const CUSTOMER_DELETE_PERMISSIONS = [
  "customers.delete",
  "customers.*",
] as const;

const SITE_CREATE_PERMISSIONS = ["sites.create", "sites.*"] as const;
const SITE_UPDATE_PERMISSIONS = ["sites.update", "sites.*"] as const;
const SITE_DELETE_PERMISSIONS = ["sites.delete", "sites.*"] as const;

export interface ResourceActionCapabilities {
  create: boolean;
  update: boolean;
  delete: boolean;
}

export interface EmployeeActionCapabilities extends ResourceActionCapabilities {
  confirmOnboarding: boolean;
}

export interface UserActionCapabilities {
  customers: ResourceActionCapabilities;
  sites: ResourceActionCapabilities;
  employees: EmployeeActionCapabilities;
}

export interface UserCapabilities {
  home: boolean;
  profile: boolean;
  settings: boolean;
  organization: boolean;
  customers: boolean;
  sites: boolean;
  employees: boolean;
  activityLogs: boolean;
  actions: UserActionCapabilities;
}

export type RestrictedFeature = Exclude<
  keyof UserCapabilities,
  "home" | "profile" | "settings" | "actions"
>;

export function hasUserPermission(
  user: User | null | undefined,
  permission: string
): boolean {
  if (!user?.permissions?.length) {
    return false;
  }

  if (user.permissions.includes(permission)) {
    return true;
  }

  if (!permission.includes(".")) {
    return false;
  }

  const [resource] = permission.split(".");

  return user.permissions.includes(`${resource}.*`);
}

export function hasAnyUserPermission(
  user: User | null | undefined,
  permissions: readonly string[]
): boolean {
  return permissions.some((permission) => hasUserPermission(user, permission));
}

export function getUserCapabilities(
  user: User | null | undefined
): UserCapabilities {
  const isAuthenticated = user !== null && user !== undefined;
  const hasCustomerAccess = user?.hasCustomerAccess ?? false;
  const hasSiteAccess = user?.hasSiteAccess ?? false;
  const canCreateCustomers =
    isAuthenticated && hasAnyUserPermission(user, CUSTOMER_CREATE_PERMISSIONS);
  const canUpdateCustomers =
    isAuthenticated && hasAnyUserPermission(user, CUSTOMER_UPDATE_PERMISSIONS);
  const canDeleteCustomers =
    isAuthenticated && hasAnyUserPermission(user, CUSTOMER_DELETE_PERMISSIONS);
  const canCreateSites =
    isAuthenticated && hasAnyUserPermission(user, SITE_CREATE_PERMISSIONS);
  const canUpdateSites =
    isAuthenticated && hasAnyUserPermission(user, SITE_UPDATE_PERMISSIONS);
  const canDeleteSites =
    isAuthenticated && hasAnyUserPermission(user, SITE_DELETE_PERMISSIONS);
  return {
    home: isAuthenticated,
    profile: isAuthenticated,
    settings: isAuthenticated,
    organization: false,
    customers:
      isAuthenticated &&
      (hasCustomerAccess ||
        hasAnyUserPermission(user, CUSTOMER_FEATURE_VIEW_PERMISSIONS)),
    sites:
      isAuthenticated &&
      (hasSiteAccess ||
        hasAnyUserPermission(user, SITE_FEATURE_VIEW_PERMISSIONS)),
    employees: false,
    activityLogs:
      isAuthenticated &&
      hasAnyUserPermission(user, ACTIVITY_LOG_FEATURE_PERMISSIONS),
    actions: {
      customers: {
        create: canCreateCustomers,
        update: canUpdateCustomers,
        delete: canDeleteCustomers,
      },
      sites: {
        create: canCreateSites,
        update: canUpdateSites,
        delete: canDeleteSites,
      },
      employees: {
        create: false,
        update: false,
        delete: false,
        confirmOnboarding: false,
      },
    },
  };
}

export function getMembershipCapabilities(
  isAuthenticated: boolean,
  membership: MembershipUiAuthorization | null,
  resource: ResourceUiAuthorization | null
): UserCapabilities {
  const collections = membership?.collections;
  const targetless = membership?.targetless_actions;
  const actions = membership ? resource?.actions : undefined;

  return {
    home: isAuthenticated,
    profile: isAuthenticated,
    settings: isAuthenticated,
    organization: !!collections && collections.establishments !== "none",
    customers: !!collections && collections.customers !== "none",
    sites: !!collections && collections.sites !== "none",
    employees: !!collections && collections.employees !== "none",
    activityLogs: !!collections && collections.activity_logs !== "none",
    actions: {
      customers: {
        create: targetless?.includes("customers.create") ?? false,
        update: actions?.includes("customers.transactional_edit") ?? false,
        delete: actions?.includes("customers.delete") ?? false,
      },
      sites: {
        create: targetless?.includes("sites.create") ?? false,
        update: actions?.includes("sites.update") ?? false,
        delete: actions?.includes("sites.delete") ?? false,
      },
      employees: {
        create: targetless?.includes("employees.create") ?? false,
        update: actions?.includes("employees.update") ?? false,
        delete: actions?.includes("employees.delete") ?? false,
        confirmOnboarding: actions?.includes("onboarding.confirm") ?? false,
      },
    },
  };
}
