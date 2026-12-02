// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useCallback } from "react";
import { Navigate, useParams } from "react-router";
import type { UiResourceKind } from "@/types/api";
import { getSelectedActiveMembership } from "../contexts/auth-context";
import { ResourceUiAuthorizationContext } from "../contexts/resource-ui-authorization";
import type { RestrictedFeature, UserCapabilities } from "../lib/capabilities";
import { useBoundUiAuthorization } from "../hooks/useBoundUiAuthorization";
import { getResourceUiAuthorization } from "../services/uiAuthorizationApi";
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
  resourceKind?: UiResourceKind;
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
  resourceKind,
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
  const memberships = auth.membershipContext;
  const currentMembershipId =
    getSelectedActiveMembership(memberships)?.membership_id;
  const { id } = useParams();
  const readResource = useCallback(
    (signal: AbortSignal) =>
      resourceKind && id
        ? getResourceUiAuthorization(resourceKind, id, signal)
        : Promise.resolve(null),
    [id, resourceKind]
  );
  const usesMembershipAuthorization =
    memberships !== undefined || auth.uiAuthorization !== undefined;
  const isResourceRoute =
    usesMembershipAuthorization && resourceKind !== undefined;
  const resource = useBoundUiAuthorization(
    isResourceRoute &&
      auth.uiAuthorization?.authorization?.context.membership_id ===
        currentMembershipId &&
      user?.emailVerified
      ? (currentMembershipId ?? null)
      : null,
    auth.membershipGeneration,
    JSON.stringify([resourceKind, id]),
    readResource
  );
  const capabilities = useUserCapabilities(resource.authorization);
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

          if (usesMembershipAuthorization && !currentMembershipId) {
            return membershipFallback;
          }

          if (
            auth.uiAuthorization?.status === "loading" ||
            (isResourceRoute && resource.status === "loading")
          ) {
            return <RouteLoadingState />;
          }

          const actionAllowed = requiredAction?.(capabilities);
          const featureAllowed = isResourceRoute
            ? resource.authorization !== null
            : capabilities[feature] ||
              (usesMembershipAuthorization && actionAllowed === true);
          const content = !featureAllowed ? (
            fallbackPath ? (
              <Navigate to={fallbackPath} replace />
            ) : (
              <>{missingFeatureElement}</>
            )
          ) : actionAllowed === false ? (
            <>{deniedActionElement}</>
          ) : (
            <Fragment key={auth.membershipGeneration ?? currentMembershipId}>
              <ResourceUiAuthorizationContext.Provider
                value={resource.authorization}
              >
                {children}
              </ResourceUiAuthorizationContext.Provider>
            </Fragment>
          );

          return content;
        }}
      </EmailVerificationGate>
    </RoutePrivacyShieldState>
  );
}
