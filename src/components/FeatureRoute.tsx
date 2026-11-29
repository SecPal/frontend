// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment } from "react";
import { Navigate } from "react-router";
import type { RestrictedFeature, UserCapabilities } from "../lib/capabilities";
import { useAuth } from "../hooks/useAuth";
import { useUserCapabilities } from "../hooks/useUserCapabilities";
import { authStorage } from "../services/storage";
import { EmailVerificationGate } from "./EmailVerificationGate";
import {
  isRouteAuthBootstrapPending,
  isRouteAuthSnapshotRevalidating,
} from "./routeGuardAuth";
import { LoginRouteLoadingState } from "./LoginRouteState";
import {
  RouteAccessDeniedState,
  RouteBootstrapRecoveryState,
  RouteLoadingState,
  RoutePrivacyShieldState,
  RouteVaultLockedState,
} from "./RouteGuardState";
import {
  getSensitiveUiState,
  isPrivacyShieldState,
  isVaultLockedState,
} from "../lib/sensitiveUiState";

interface FeatureRouteProps {
  children: React.ReactNode;
  feature: RestrictedFeature;
  fallbackPath?: string;
  missingFeatureElement?: React.ReactNode;
  membershipFallback?: React.ReactNode;
  requiredAction?: (capabilities: UserCapabilities) => boolean;
  deniedActionElement?: React.ReactNode;
  /**
   * Optional placeholder rendered in the content slot while a stored session
   * snapshot is being revalidated (`isLoading && user !== null`). Rendered
   * inside `EmailVerificationGate`, so unverified persisted users still see
   * the verification screen instead of the placeholder.
   */
  revalidatingFallback?: React.ReactNode;
}

export function FeatureRoute({
  children,
  feature,
  fallbackPath,
  missingFeatureElement = <RouteAccessDeniedState />,
  membershipFallback = <RouteAccessDeniedState />,
  requiredAction,
  deniedActionElement = <RouteAccessDeniedState />,
  revalidatingFallback,
}: FeatureRouteProps) {
  const auth = useAuth();
  const {
    bootstrapRecoveryReason,
    isAuthenticated,
    isPrivacyShielded = false,
    isVaultLocked = false,
    hidePrivacyShield,
    logout,
    retryBootstrap,
    sensitiveUiState,
    unlock,
    user,
  } = auth;
  const capabilities = useUserCapabilities();
  const routeSensitiveUiState =
    sensitiveUiState ??
    getSensitiveUiState({
      isPrivacyShieldVisible: isPrivacyShielded,
      isVaultLocked,
    });

  if (isRouteAuthBootstrapPending(auth)) {
    if (!authStorage.hasStoredUser()) {
      return <LoginRouteLoadingState />;
    }

    return <RouteLoadingState />;
  }

  if (bootstrapRecoveryReason) {
    return (
      <RouteBootstrapRecoveryState
        onRetry={retryBootstrap}
        onSignInAgain={logout}
        reason={bootstrapRecoveryReason}
      />
    );
  }

  if (isVaultLockedState(routeSensitiveUiState)) {
    return (
      <RouteVaultLockedState
        onUnlock={unlock ?? (async () => false)}
        onSignInAgain={logout}
      />
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  const isRevalidating = isRouteAuthSnapshotRevalidating(auth);

  return (
    <RoutePrivacyShieldState
      isActive={isPrivacyShieldState(routeSensitiveUiState)}
      onDismiss={hidePrivacyShield ?? (() => {})}
    >
      <EmailVerificationGate
        user={user}
        onRetry={retryBootstrap}
        onSignInAgain={logout}
      >
        {() => {
          if (isRevalidating && revalidatingFallback !== undefined) {
            return <>{revalidatingFallback}</>;
          }

          const memberships = auth.membershipContext;
          const currentMembership = memberships?.memberships.find(
            (membership) =>
              membership.selected && membership.status === "active"
          );
          if (memberships !== undefined && !currentMembership) {
            return membershipFallback;
          }

          const content = !capabilities[feature] ? (
            fallbackPath ? (
              <Navigate to={fallbackPath} replace />
            ) : (
              <>{missingFeatureElement}</>
            )
          ) : requiredAction && !requiredAction(capabilities) ? (
            <>{deniedActionElement}</>
          ) : (
            <Fragment
              key={
                auth.membershipGeneration ?? currentMembership?.membership_id
              }
            >
              {children}
            </Fragment>
          );

          return content;
        }}
      </EmailVerificationGate>
    </RoutePrivacyShieldState>
  );
}
