// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Authentication and MFA API types.
 *
 * Derived from the shared API contract in `contracts/docs/openapi.yaml` and
 * aligned with the current backend/runtime behavior for frontend session flows.
 */

import type { components } from "./openapi.generated";

type Schemas = components["schemas"];

export type GlobalIdentity = Schemas["GlobalIdentity"];
export type SessionLoginResponse = Schemas["SessionLoginResponse"];
export type MembershipContext = Schemas["MembershipContext"];
export type MembershipSummary = Schemas["MembershipSummary"];
export type MembershipPreference = Schemas["MembershipPreference"];
export type SelectMembershipRequest = Schemas["SelectMembershipRequest"];
export type UpdateMembershipPreferenceRequest =
  Schemas["UpdateMembershipPreferenceRequest"];
export type MembershipUnavailable = Schemas["MembershipUnavailable"];
export type MembershipUiAuthorization = Schemas["MembershipUiAuthorization"];
export type ResourceUiAuthorization = Schemas["ResourceUiAuthorization"];
export type UiAuthorizationContext = Schemas["UiAuthorizationContext"];
export type UiResourceAction = Schemas["UiResourceAction"];
export type UiResourceKind = Schemas["UiResourceKind"];
export type UiTargetlessAction = Schemas["UiTargetlessAction"];
export type OnboardingEmploymentStart = Schemas["OnboardingEmploymentStart"];
export type OnboardingStepsResponse = Schemas["OnboardingStepsResponse"];

export type AuthenticatedUserId = number | string;

export interface AuthenticatedUserEmployee {
  id: string;
  contract_start_date: string | null;
}

export interface AuthenticatedUser {
  id: AuthenticatedUserId;
  name: string;
  email: string;
  emailVerified: boolean;
  roles: string[];
  permissions: string[];
  hasOrganizationalScopes: boolean;
  hasCustomerAccess: boolean;
  hasSiteAccess: boolean;
  employee?: AuthenticatedUserEmployee | null;
}

export interface TokenLoginResponse {
  token: string;
  user: AuthenticatedUser;
}

export interface VerificationNotificationResponse {
  message: string;
}

export type MfaLoginPurpose = "login";
export type MfaLoginContext = "session" | "token";
export type MfaPrimaryMethod = "totp";
export type MfaVerificationMethod = "totp" | "recovery_code";

export interface MfaChallenge {
  id: string;
  purpose: MfaLoginPurpose;
  login_context: MfaLoginContext;
  primary_method: MfaPrimaryMethod;
  available_methods: MfaVerificationMethod[];
  expires_at: string;
}

export interface LoginMfaChallengeResponse {
  challenge: MfaChallenge;
}

export type CompletedLoginResponse = Schemas["CompletedLoginResponse"];
export type PasskeyLoginResponse =
  Schemas["PasskeySessionLoginResponse"] | Schemas["PasskeyTokenLoginResponse"];

export interface MfaStatus {
  enabled: boolean;
  method: "totp" | null;
  recovery_codes_remaining: number;
  recovery_codes_generated_at: string | null;
  enrolled_at: string | null;
}

export interface MfaStatusResponse {
  data: MfaStatus;
}

export interface TotpCodeRequest {
  code: string;
}

export interface MfaVerificationCodeRequest {
  method: MfaVerificationMethod;
  code: string;
}

export interface TotpEnrollmentPreparation {
  issuer: string;
  account_name: string;
  manual_entry_key: string;
  otpauth_uri: string;
  expires_at: string;
}

export interface MfaTotpEnrollmentResponse {
  data: TotpEnrollmentPreparation;
}

export interface MfaRecoveryCodeReveal {
  codes: string[];
  generated_at: string;
}

export interface MfaRecoveryCodeRevealPayload {
  status: MfaStatus;
  recovery_codes: MfaRecoveryCodeReveal;
}

export interface MfaRecoveryCodeRevealResponse {
  data: MfaRecoveryCodeRevealPayload;
}

export type PasskeyTransport = Schemas["PasskeyTransport"];

export interface PasskeyCredentialSummary {
  id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
  transports: PasskeyTransport[];
}

export interface PasskeyListResponse {
  data: PasskeyCredentialSummary[];
}

export interface PasskeyCredentialParameter {
  type: "public-key";
  alg: number;
}

export interface PasskeyAuthenticatorSelection {
  authenticator_attachment?: "cross-platform" | "platform";
  resident_key?: "discouraged" | "preferred" | "required";
  require_resident_key?: boolean;
  user_verification?: "discouraged" | "preferred" | "required";
}

export interface PasskeyRegistrationPublicKeyOptions {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; display_name: string };
  pub_key_cred_params: PasskeyCredentialParameter[];
  timeout?: number;
  exclude_credentials?: PasskeyCredentialDescriptor[];
  authenticator_selection?: PasskeyAuthenticatorSelection;
  attestation?: "direct" | "enterprise" | "indirect" | "none" | (string & {});
}

export interface PasskeyRegistrationChallengeResponse {
  data: {
    challenge_id: string;
    public_key: PasskeyRegistrationPublicKeyOptions;
    expires_at?: string;
  };
}

export interface PasskeyDeletionResponse {
  message: string;
  data: {
    remaining_passkeys: number;
  };
}

export interface PasskeyCredentialDescriptor {
  type: "public-key";
  id: string;
  transports?: PasskeyTransport[];
}

export interface PasskeyAuthenticationPublicKeyOptions {
  challenge: string;
  rp_id: string;
  timeout?: number;
  user_verification?: "discouraged" | "preferred" | "required";
  allow_credentials?: PasskeyCredentialDescriptor[];
}

export interface PasskeyAuthenticationChallengeResponse {
  data: {
    challenge_id: string;
    public_key: PasskeyAuthenticationPublicKeyOptions;
    mediation: "conditional" | "optional" | "required" | "silent" | string;
    expires_at: string;
  };
}

export interface PasskeyAssertionResponsePayload {
  client_data_json: string;
  authenticator_data: string;
  signature: string;
  user_handle?: string | null;
}

export interface PasskeyAuthenticationCredential {
  id: string;
  raw_id: string;
  type: "public-key";
  response: PasskeyAssertionResponsePayload;
  client_extension_results?: Record<string, unknown>;
}

export interface PasskeyAuthenticationVerificationRequest {
  credential: PasskeyAuthenticationCredential;
}

export type PasskeyAttestationResponsePayload =
  Schemas["PasskeyAttestationResponse"];
export type PasskeyRegistrationCredential =
  Schemas["PasskeyRegistrationCredential"];

export type PasskeyCurrentPasswordStepUpRequest =
  Schemas["PasskeyCurrentPasswordStepUpRequest"];
export type PasskeyRegistrationVerificationRequest =
  Schemas["PasskeyRegistrationVerificationRequest"];

export interface PasskeyRegistrationResponse {
  data: {
    credential: PasskeyCredentialSummary;
    total_passkeys: number;
  };
}
