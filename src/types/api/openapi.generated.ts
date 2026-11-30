// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

// OpenAPI component type output for frontend API aliases.
// Source: contracts/docs/openapi.yaml

import type {
  PasskeyAuthenticationCredential,
  PasskeyAuthenticationPublicKeyOptions,
} from "./auth";

export interface components {
  schemas: {
    AccessRight: {
      kind: "permission" | "role";
      name: string;
    };
    AccessScope:
      | { kind: "tenant" | "linked_employee" }
      | {
          kind: "establishment" | "customer" | "site" | "recipient_membership";
          target_id: string;
        };
    AccessGrant: {
      right: components["schemas"]["AccessRight"];
      scopes: components["schemas"]["AccessScope"][];
      valid_from: string;
      valid_until: string | null;
    };
    AccessAssignment: {
      id: string;
      grant: components["schemas"]["AccessGrant"];
      revoked_at: string | null;
    };
    AccessAssignmentList: {
      data: components["schemas"]["AccessAssignmentListEntry"][];
    };
    AccessAssignmentListEntry: {
      id: string;
      grant: components["schemas"]["AccessGrant"];
      revoked_at: string | null;
      revocable: boolean;
    };
    AccessRecipient: {
      membership_id: string;
      display_name: string | null;
      status: "active" | "planned" | "suspended";
    };
    AccessRecipientPage: {
      active_membership_id: string;
      data: components["schemas"]["AccessRecipient"][];
      next_cursor: string | null;
    };
    StartIdentityEmailOperation: {
      email: string;
    };
    EmailChangeRequest: {
      email: string;
      current_password: string;
      second_factor:
        | { method: "totp"; code: string }
        | {
            method: "passkey";
            challenge_id: string;
            credential: PasskeyAuthenticationCredential;
          };
    };
    EmailChangePasskeyChallenge: {
      challenge_id: string;
      public_key: Required<
        Pick<
          PasskeyAuthenticationPublicKeyOptions,
          "challenge" | "rp_id" | "timeout"
        >
      > & {
        user_verification: "required";
      };
      expires_at: string;
    };
    ConsumeIdentityOperation: {
      token: string;
    };
    ResetPasswordRequest: {
      token: string;
      password: string;
    };
    EmployeeLinkProof: {
      first_name: string;
      last_name: string;
      date_of_birth: string;
    };
    AcceptInvitedIdentityRequest: {
      token: string;
      employee_proof?: components["schemas"]["EmployeeLinkProof"];
    };
    RegisterInvitedIdentityRequest: {
      token: string;
      name: string;
      password: string;
      employee_proof?: components["schemas"]["EmployeeLinkProof"];
    };
    IdentityRequestAccepted: {
      message: "Request accepted.";
    };
    InvitationGrants: components["schemas"]["AccessGrant"][];
    InviteMemberRequest:
      | {
          email: string;
          employee_id: string;
          grants: components["schemas"]["InvitationGrants"];
        }
      | { email: string; grants: components["schemas"]["InvitationGrants"] };
    EmployeeBwrStatusUpdateRequest: {
      status: "pending" | "active" | "suspended" | "revoked";
      bwr_id?: string | null;
      notes?: string | null;
    };
    AddressReferenceMeta: {
      source: string;
      license?: string | null;
      attribution?: string | null;
      imported_at: string;
      version_hash?: string | null;
    };
    AddressStreetSuggestion: {
      name: string;
      postal_code: string;
      locality: string;
      borough: string | null;
      suburb: string | null;
      regional_key: string | null;
    };
    AddressLocalitySuggestion: {
      postal_code: string;
      locality: string;
    };
    AddressStreetSuggestionResponse: {
      data: components["schemas"]["AddressStreetSuggestion"][];
      meta: components["schemas"]["AddressReferenceMeta"];
    };
    AddressLocalitySuggestionResponse: {
      data: components["schemas"]["AddressLocalitySuggestion"][];
      meta: components["schemas"]["AddressReferenceMeta"];
    };
    BootstrapClientPlatform: "android" | "browser";
    BootstrapVersion: "v1";
    NotificationChannel: "android_fcm" | "web_push";
    NotificationChannelFeatureFlags: {
      android_fcm: boolean;
      web_push: boolean;
    };
    AndroidFcmPublicRuntimeMetadata: {
      api_key: string;
      project_id: string;
      application_id: string;
      sender_id: string;
    };
    WebPushPublicRuntimeMetadata: {
      vapid_public_key: string;
    };
    AndroidFcmNotificationChannelRuntime: {
      channel: "android_fcm";
      metadata_revision: number;
      public_runtime_metadata: components["schemas"]["AndroidFcmPublicRuntimeMetadata"];
    };
    WebPushNotificationChannelRuntime: {
      channel: "web_push";
      metadata_revision: number;
      public_runtime_metadata: components["schemas"]["WebPushPublicRuntimeMetadata"];
    };
    NotificationChannelRuntimeMetadata: {
      android_fcm?: components["schemas"]["AndroidFcmNotificationChannelRuntime"];
      web_push?: components["schemas"]["WebPushNotificationChannelRuntime"];
    };
    BootstrapInstanceMetadata: {
      display_name: string;
    };
    BootstrapFeatureFlags: {
      password_login: boolean;
      passkey_login: boolean;
      notification_channels: components["schemas"]["NotificationChannelFeatureFlags"];
    };
    BootstrapCompatibility: {
      bootstrap_version: components["schemas"]["BootstrapVersion"];
      schema_version: number;
      minimum_supported_app_version: string;
      minimum_supported_app_build: number;
    };
    BootstrapConfiguration: {
      client_platform: components["schemas"]["BootstrapClientPlatform"];
      api_base_url: string;
      instance: components["schemas"]["BootstrapInstanceMetadata"];
      compatibility: components["schemas"]["BootstrapCompatibility"];
      features: components["schemas"]["BootstrapFeatureFlags"];
      notification_channels?: components["schemas"]["NotificationChannelRuntimeMetadata"];
    };
    BootstrapResponse: {
      data: components["schemas"]["BootstrapConfiguration"];
    };
    PasskeyTransport: "ble" | "hybrid" | "internal" | "nfc" | "usb";
    PasskeyAttestationResponse: {
      client_data_json: string;
      attestation_object: string;
      transports?: components["schemas"]["PasskeyTransport"][];
    };
    PasskeyCredentialWrapperBase: {
      id: string;
      raw_id: string;
      type: "public-key";
      client_extension_results?: Record<string, unknown>;
    };
    PasskeyRegistrationCredential: components["schemas"]["PasskeyCredentialWrapperBase"] & {
      response: components["schemas"]["PasskeyAttestationResponse"];
    };
    PasskeyCurrentPasswordStepUpRequest: {
      current_password: string;
    };
    PasskeyRegistrationVerificationRequest: components["schemas"]["PasskeyCurrentPasswordStepUpRequest"] & {
      credential: components["schemas"]["PasskeyRegistrationCredential"];
      label?: string | null;
    };
    OrganizationalUnitType:
      | "holding"
      | "company"
      | "region"
      | "branch"
      | "division"
      | "department"
      | "custom";
    OrganizationalUnitPermissions: {
      create_child: boolean;
      update: boolean;
      delete: boolean;
      manage_scopes: boolean;
    };
    OrganizationalUnit: {
      id: string;
      type: components["schemas"]["OrganizationalUnitType"];
      name: string;
      custom_type_name?: string | null;
      description?: string | null;
      metadata?: Record<string, unknown> | null;
      is_legal_entity: boolean;
      is_establishment: boolean;
      is_active?: boolean;
      is_assignable?: boolean;
      parent?: components["schemas"]["OrganizationalUnit"] | null;
      permissions?: components["schemas"]["OrganizationalUnitPermissions"];
      children?: components["schemas"]["OrganizationalUnit"][];
      ancestors?: components["schemas"]["OrganizationalUnit"][];
      descendants?: components["schemas"]["OrganizationalUnit"][];
      created_at: string;
      updated_at: string;
    };
    OrganizationalUnitCreateRequest: {
      name: string;
      type: components["schemas"]["OrganizationalUnitType"];
      custom_type_name?: string | null;
      description?: string | null;
      metadata?: Record<string, unknown> | null;
      parent_id?: string | null;
      is_legal_entity?: boolean;
      is_establishment?: boolean;
      is_active?: boolean;
      is_assignable?: boolean;
    };
    OrganizationalUnitUpdateRequest: {
      name?: string;
      type?: components["schemas"]["OrganizationalUnitType"];
      custom_type_name?: string | null;
      description?: string | null;
      metadata?: Record<string, unknown> | null;
      is_legal_entity?: boolean;
      is_establishment?: boolean;
      is_active?: boolean;
      is_assignable?: boolean;
    };
    OrganizationalUnitPaginationMeta: {
      current_page: number;
      last_page: number;
      per_page: number;
      total: number;
      root_unit_ids: string[];
    };
    OrganizationalUnitCollectionResponse: {
      data: components["schemas"]["OrganizationalUnit"][];
      meta: components["schemas"]["OrganizationalUnitPaginationMeta"];
    };
    Address: {
      street: string;
      house_number?: string | null;
      city: string;
      postal_code: string;
      country: string;
      latitude?: number | null;
      longitude?: number | null;
    };
    Contact: {
      name: string;
      email?: string | null;
      phone?: string | null;
      position?: string | null;
    };
    Customer: {
      id: string;
      customer_number: string;
      legal_entity_id: string;
      vat_id?: string | null;
      name: string;
      billing_address: components["schemas"]["Address"];
      is_active: boolean;
      sites_count?: number;
      customer_establishments: components["schemas"]["CustomerEstablishment"][];
      created_at: string;
      updated_at: string;
      deleted_at?: string | null;
    };
    LegalEntityLookup: {
      id: string;
      name: string;
    };
    EstablishmentLookup: {
      id: string;
      name: string;
    };
    CustomerEstablishment: {
      id: string;
      customer_id: string;
      establishment_id: string;
      contact_name?: string | null;
      phone?: string | null;
      email?: string | null;
      comments?: string | null;
      created_at: string;
      updated_at: string;
    };
    CustomerEstablishmentCreateRequest: {
      customer_id: string;
      establishment_id: string;
      contact_name?: string | null;
      phone?: string | null;
      email?: string | null;
      comments?: string | null;
    };
    CustomerEstablishmentUpdateRequest: {
      contact_name?: string | null;
      phone?: string | null;
      email?: string | null;
      comments?: string | null;
    };
    CustomerCreateRequest: {
      legal_entity_id: string;
      vat_id?: string | null;
      name: string;
      billing_address: components["schemas"]["Address"];
      is_active?: boolean;
    };
    CustomerUpdateRequest: {
      legal_entity_id?: string;
      vat_id?: string | null;
      name?: string;
      billing_address?: components["schemas"]["Address"];
      is_active?: boolean;
    };
    CustomerTransactionalEditEstablishmentRequest: components["schemas"]["CustomerEstablishmentCreateRequest"];
    CustomerTransactionalEditCustomerRequest: components["schemas"]["CustomerUpdateRequest"];
    StrongEntityTag: string;
    CustomerTransactionalEditRequest: {
      customer: components["schemas"]["CustomerTransactionalEditCustomerRequest"];
      customer_establishments: components["schemas"]["CustomerTransactionalEditEstablishmentRequest"][];
    };
    CustomerTransactionalEditRequiredRelationships: {
      customer_establishments: components["schemas"]["CustomerEstablishment"][];
    };
    CustomerTransactionalEditResult: components["schemas"]["Customer"] &
      components["schemas"]["CustomerTransactionalEditRequiredRelationships"];
    CustomerTransactionalEditResponse: {
      data: components["schemas"]["CustomerTransactionalEditResult"];
    };
    /** @description Authenticated caller's global identity. Functional authorization belongs to the active membership. */
    GlobalIdentity: {
      id: components["schemas"]["IdentityIdentifier"];
      /** @example John Doe */
      name: string;
      /**
       * Format: email
       * @example john.doe@secpal.app
       */
      email: string;
      /**
       * @description Whether the caller's current email version has been verified.
       * @example true
       */
      emailVerified: boolean;
    };
    /**
     * Format: uuid
     * @example 550e8400-e29b-41d4-a716-446655440001
     */
    IdentityIdentifier: string;
    /**
     * @description For several active memberships, ask after sign-in or resume the last still-active membership of this session or device.
     * @enum {string}
     */
    MembershipPreference: "ask" | "resume_last";
    MembershipSummary: {
      /** @description Canonical lowercase membership UUID. */
      membership_id: components["schemas"]["IdentityIdentifier"];
      /** @description Display name of the tenant represented by the caller's own membership. */
      tenant_name: string;
      /** @enum {string} */
      status: "active" | "planned";
      /** @description Whether this active membership provides the current credential's tenant context. */
      selected: boolean;
      /** @description Present only when this membership links to a tenant-local Employee. The link confers no rights. */
      employee_id?: components["schemas"]["IdentityIdentifier"];
    };
    /**
     * @description The caller's active and planned memberships, each represented once by membership_id.
     *     Only active memberships are selectable. The selected entry, if present, is the active
     *     context of the current credential. With one active membership, it is selected
     *     automatically. With no active memberships, only global flows are available.
     *     Suspended and ended memberships are excluded. Before publishing any context, the server
     *     must reject repeated membership IDs using the keyed uniqueness rule below. A duplicate
     *     rejects the whole response with a generic server error before issuing a credential or
     *     committing a membership switch.
     */
    MembershipContext: {
      preference: components["schemas"]["MembershipPreference"];
      memberships: components["schemas"]["MembershipSummary"][];
    };
    /**
     * @description Selection at the end of sign-in. With several active memberships, ask waits for an
     *     explicit choice. Resume_last selects only the last still-active membership for this
     *     session or device. If it is no longer selectable, an explicit choice is required.
     */
    SignInMembershipContext: components["schemas"]["MembershipContext"] &
      unknown;
    SelectMembershipRequest: {
      /** @description Membership to resolve within the authenticated caller's currently selectable memberships. */
      membership_id: components["schemas"]["IdentityIdentifier"];
    };
    UpdateMembershipPreferenceRequest: {
      preference: components["schemas"]["MembershipPreference"];
    };
    ApiTimestamp: string;
    UiAuthorizationCoverage: "none" | "scoped" | "tenant";
    UiAuthorizationContext: {
      /**
       * Format: uuid
       * @description The selected active membership of the credential used for this response.
       */
      membership_id: string;
      checked_at: components["schemas"]["ApiTimestamp"];
      expires_at: components["schemas"]["ApiTimestamp"];
    };
    UiCollectionAuthorization: {
      customers: components["schemas"]["UiAuthorizationCoverage"];
      sites: components["schemas"]["UiAuthorizationCoverage"];
      employees: components["schemas"]["UiAuthorizationCoverage"];
      establishments: components["schemas"]["UiAuthorizationCoverage"];
      activity_logs: components["schemas"]["UiAuthorizationCoverage"];
    };
    UiAccessAdministration: {
      read: components["schemas"]["UiAuthorizationCoverage"];
      assign_permission: components["schemas"]["UiAuthorizationCoverage"];
      assign_role: components["schemas"]["UiAuthorizationCoverage"];
      assign_scope: components["schemas"]["UiAuthorizationCoverage"];
      revoke: components["schemas"]["UiAuthorizationCoverage"];
    };
    UiTargetlessAction:
      | "customers.create"
      | "sites.create"
      | "employees.create"
      | "memberships.invite";
    MembershipUiAuthorization: {
      context: components["schemas"]["UiAuthorizationContext"];
      collections: components["schemas"]["UiCollectionAuthorization"];
      targetless_actions: components["schemas"]["UiTargetlessAction"][];
      administration: components["schemas"]["UiAccessAdministration"];
    };
    MembershipUiAuthorizationResponse: {
      authorization: components["schemas"]["MembershipUiAuthorization"] | null;
    };
    UiResourceKind: "customer" | "site" | "employee";
    UiResourceAction:
      | "customers.transactional_edit"
      | "customers.delete"
      | "sites.update"
      | "sites.delete"
      | "employees.update"
      | "employees.delete"
      | "onboarding.confirm";
    ResourceUiAuthorization: {
      context: components["schemas"]["UiAuthorizationContext"];
      actions: components["schemas"]["UiResourceAction"][];
    };
    ResourceUiAuthorizationResponse: {
      authorization: components["schemas"]["ResourceUiAuthorization"] | null;
    };

    NullableApiTimestamp: components["schemas"]["ApiTimestamp"] | null;
    EmployeeStatus:
      "applicant" | "pre_contract" | "active" | "on_leave" | "terminated";
    OnboardingEmploymentStart:
      | {
          /** @constant */
          status: "available";
          /** Format: date */
          date: string;
        }
      | {
          /** @enum {string} */
          status: "missing" | "ambiguous";
          date: null;
        };
    OnboardingStepsResponse: {
      data: {
        /**
         * Format: uuid
         * @example 550e8400-e29b-41d4-a716-446655440000
         */
        employee_id: string;
        status: components["schemas"]["EmployeeStatus"];
        employment_start: components["schemas"]["OnboardingEmploymentStart"];
        /** @description Runtime onboarding steps payload stored on the employee record. */
        onboarding_steps?: {
          [key: string]: unknown;
        } | null;
        /** @example 2025-03-08T10:00:00Z */
        onboarding_started_at?: components["schemas"]["NullableApiTimestamp"];
        /** @example false */
        onboarding_completed: boolean;
        /** @example null */
        onboarding_completed_at?: components["schemas"]["NullableApiTimestamp"];
      };
    };
    MembershipUnavailable: {
      /** @constant */
      message: "This membership is unavailable.";
      /** @constant */
      code: "MEMBERSHIP_UNAVAILABLE";
    };
    SessionLoginResponse: {
      user: components["schemas"]["GlobalIdentity"];
      membership_context: components["schemas"]["SignInMembershipContext"];
    };
    CompletedLoginResponse:
      | {
          user: components["schemas"]["GlobalIdentity"];
          membership_context: components["schemas"]["SignInMembershipContext"];
          authentication: {
            /**
             * @example session
             * @enum {string}
             */
            mode: "session";
            /** @example true */
            mfa_completed: boolean;
          };
        }
      | {
          /**
           * @description Bearer token for the completed token-based login.
           * @example 1|abcdefghijklmnopqrstuvwxyz1234567890
           */
          token: string;
          user: components["schemas"]["GlobalIdentity"];
          membership_context: components["schemas"]["SignInMembershipContext"];
          authentication: {
            /**
             * @example token
             * @enum {string}
             */
            mode: "token";
            /** @example true */
            mfa_completed: boolean;
          };
        };
    PasskeyAuthenticationResult: {
      /**
       * @example passkey
       * @enum {string}
       */
      method: "passkey";
      /**
       * @description Passkey verification satisfies the phishing-resistant sign-in path directly, so no additional phase-1 MFA challenge is returned from these endpoints.
       * @example true
       */
      mfa_completed: boolean;
    };
    PasskeySessionAuthenticationResult: components["schemas"]["PasskeyAuthenticationResult"] & {
      /**
       * @example session
       * @enum {string}
       */
      mode: "session";
    };
    PasskeyTokenAuthenticationResult: components["schemas"]["PasskeyAuthenticationResult"] & {
      /**
       * @example token
       * @enum {string}
       */
      mode: "token";
    };
    PasskeySessionLoginResponse: {
      user: components["schemas"]["GlobalIdentity"];
      membership_context: components["schemas"]["SignInMembershipContext"];
      authentication: components["schemas"]["PasskeySessionAuthenticationResult"];
    };
    PasskeyTokenLoginResponse: {
      /**
       * @description Bearer token for the completed token-based passkey login.
       * @example 1|abcdefghijklmnopqrstuvwxyz1234567890
       */
      token: string;
      user: components["schemas"]["GlobalIdentity"];
      membership_context: components["schemas"]["SignInMembershipContext"];
      authentication: components["schemas"]["PasskeyTokenAuthenticationResult"];
    };
  };
}
