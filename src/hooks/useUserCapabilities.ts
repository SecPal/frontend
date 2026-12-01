// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useContext, useMemo } from "react";
import { getSelectedActiveMembership } from "../contexts/auth-context";
import { ResourceUiAuthorizationContext } from "../contexts/resource-ui-authorization";
import {
  getMembershipCapabilities,
  getUserCapabilities,
} from "../lib/capabilities";
import { useAuth } from "./useAuth";

export function useUserCapabilities(
  resourceOverride?: React.ContextType<typeof ResourceUiAuthorizationContext>
) {
  const { user, membershipContext, uiAuthorization } = useAuth();
  const routeResource = useContext(ResourceUiAuthorizationContext);
  const resource =
    resourceOverride === undefined ? routeResource : resourceOverride;
  const usesMembershipAuthorization =
    membershipContext !== undefined || uiAuthorization !== undefined;
  const membership = uiAuthorization?.authorization ?? null;
  const activeMembership = getSelectedActiveMembership(membershipContext);
  const currentMembership =
    membership?.context.membership_id === activeMembership?.membership_id
      ? membership
      : null;
  const currentResource =
    resource?.context.membership_id === currentMembership?.context.membership_id
      ? resource
      : null;

  return useMemo(
    () =>
      usesMembershipAuthorization
        ? getMembershipCapabilities(!!user, currentMembership, currentResource)
        : getUserCapabilities(user),
    [usesMembershipAuthorization, currentMembership, currentResource, user]
  );
}

export function useInvitationContext() {
  const auth = useAuth();
  const membership = getSelectedActiveMembership(auth.membershipContext);
  const authorization = auth.uiAuthorization?.authorization;
  if (
    !auth.isAuthenticated ||
    auth.isMembershipChanging ||
    auth.uiAuthorization?.status !== "ready" ||
    !membership ||
    authorization?.context.membership_id !== membership.membership_id ||
    !authorization.targetless_actions.includes("memberships.invite")
  ) {
    return null;
  }
  return {
    membership,
    generation: auth.membershipGeneration,
    administration: authorization.administration,
  };
}
