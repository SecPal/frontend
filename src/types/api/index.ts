// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { components } from "./openapi.generated";

export * from "../customers";
export * from "./auth";
export * from "./bootstrap";
export * from "./employees";
export * from "./notifications";
export * from "./organizational";
export * from "./release";

export type AccessGrant = components["schemas"]["AccessGrant"];
export type AccessAssignment = components["schemas"]["AccessAssignment"];
export type AccessAssignmentListEntry =
  components["schemas"]["AccessAssignmentListEntry"];
export type AccessAssignmentList =
  components["schemas"]["AccessAssignmentList"];
export type AccessRecipient = components["schemas"]["AccessRecipient"];
export type AccessRecipientPage = components["schemas"]["AccessRecipientPage"];

export type AddressReferenceMeta =
  components["schemas"]["AddressReferenceMeta"];
export type AddressStreetSuggestion =
  components["schemas"]["AddressStreetSuggestion"];
export type AddressLocalitySuggestion =
  components["schemas"]["AddressLocalitySuggestion"];
export type AddressStreetSuggestionResponse =
  components["schemas"]["AddressStreetSuggestionResponse"];
export type AddressLocalitySuggestionResponse =
  components["schemas"]["AddressLocalitySuggestionResponse"];
