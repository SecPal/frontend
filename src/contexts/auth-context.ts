// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createContext } from "react";
import type {
  Employee,
  EmployeeOnboardingWorkflowStatus,
  EmployeeStatus,
  MembershipContext,
  MembershipPreference,
  MembershipUiAuthorization,
} from "@/types/api";
import type { UiProjectionState } from "../hooks/useBoundUiAuthorization";
import type { SensitiveUiState } from "../lib/sensitiveUiState";

export type AuthUserId = string;
export type AuthBootstrapRecoveryReason = "timeout" | "network";
export type AuthUserEmployee = Partial<Employee>;

export interface User {
  id: AuthUserId;
  name: string;
  email: string;
  emailVerified?: boolean;
  roles?: string[];
  permissions?: string[];
  hasOrganizationalScopes?: boolean;
  hasCustomerAccess?: boolean;
  hasSiteAccess?: boolean;
  employeeStatus?: EmployeeStatus;
  onboardingWorkflowStatus?: EmployeeOnboardingWorkflowStatus;
  employee?: AuthUserEmployee | null; // Minimal employee context from auth bootstrap
}

export interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isVaultLocked?: boolean;
  isPrivacyShielded?: boolean;
  sensitiveUiState?: SensitiveUiState;
  bootstrapRecoveryReason: AuthBootstrapRecoveryReason | null;
  membershipContext?: MembershipContext | null;
  membershipGeneration?: string | null;
  uiAuthorization?: UiProjectionState<MembershipUiAuthorization>;
  isMembershipChanging?: boolean;
  selectMembership?: (membershipId: string) => Promise<void>;
  setMembershipPreference?: (preference: MembershipPreference) => Promise<void>;
  login: (
    user: User,
    membershipContext?: MembershipContext,
    sessionGeneration?: string
  ) => Promise<void>;
  logout: () => Promise<void> | void;
  lock?: () => void;
  unlock?: () => Promise<boolean>;
  showPrivacyShield?: () => void;
  hidePrivacyShield?: () => void;
  retryBootstrap: () => void;
  /**
   * Check if user has a specific permission.
   * Supports wildcard matching (e.g., "employees.*" matches "employees.read").
   */
  hasPermission: (permission: string) => boolean;
  /**
   * Check if user has any organizational scopes (for org/customer management)
   */
  hasOrganizationalAccess: () => boolean;
}

export function getSelectedActiveMembership(
  context: MembershipContext | null | undefined
) {
  return context?.memberships.find(
    ({ selected, status }) => selected && status === "active"
  );
}

export const AuthContext = createContext<AuthContextType | undefined>(
  undefined
);
