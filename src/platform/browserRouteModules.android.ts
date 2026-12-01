// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { RouteNotFoundState } from "../components/RouteGuardState";

const loadUnavailableRoute = async () => ({ default: RouteNotFoundState });

export const browserRouteModuleLoaders = {
  emailChange: loadUnavailableRoute,
  invitationIssue: loadUnavailableRoute,
  accessAdministration: loadUnavailableRoute,
} satisfies Record<
  keyof typeof import("./browserRouteModules").browserRouteModuleLoaders,
  typeof loadUnavailableRoute
>;
