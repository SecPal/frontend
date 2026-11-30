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
  const browserSession =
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
      browserSession
        ? getMembershipCapabilities(!!user, currentMembership, currentResource)
        : getUserCapabilities(user),
    [browserSession, currentMembership, currentResource, user]
  );
}
