// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

export const browserRouteModuleLoaders = {
  emailChange: () => import("../pages/Identity/EmailChangePage"),
  invitationIssue: () => import("../pages/Identity/InvitationIssuePage"),
  accessAdministration: () =>
    import("../pages/AccessAdministration/AccessAdministrationPage"),
};
