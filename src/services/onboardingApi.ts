// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  OnboardingEmploymentStart,
  OnboardingStepsResponse,
} from "@/types/api";
import { apiConfig } from "../config";
import { createSecureRandomToken } from "../lib/secureRandom";
import { isValidIsoCalendarDate } from "../utils/localDate";
import { ApiError } from "./ApiError";
import { apiFetch } from "./csrf";

/**
 * Onboarding Step
 */
export interface OnboardingStep {
  step_number: number;
  title: string;
  description?: string;
  template_id: string;
  /** Mirrors template `is_required`: optional wizard steps may be skipped when empty. */
  is_required: boolean;
  is_completed: boolean;
  submission?: OnboardingSubmission | null;
}

/**
 * Onboarding Form Template
 */
export interface OnboardingFormTemplate {
  id: string;
  tenant_id?: number | null;
  template_key?: string | null;
  name: string;
  title?: string;
  description?: string | null;
  step_number?: number;
  form_schema: Record<string, unknown>;
  is_required: boolean;
  is_system_template: boolean;
  sort_order: number;
  can_be_deleted: boolean;
  can_be_edited: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

/**
 * Onboarding Form Submission
 */
export interface OnboardingSubmission {
  id: string;
  employee_id: string;
  form_template_id: string;
  template_id?: string;
  form_data: Record<string, unknown> | null;
  status: "draft" | "submitted" | "approved" | "rejected";
  submitted_at?: string | null;
  approved_at?: string | null;
  approved_by?: {
    id: string;
    name: string;
  } | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  review_notes?: string | null;
  form_template?: OnboardingFormTemplate | null;
  template?: OnboardingFormTemplate | null;
  reviewer?: {
    id: string;
    name: string;
  } | null;
  created_at: string;
  updated_at: string;
}

/**
 * Onboarding submission create/update request
 */
export interface OnboardingSubmissionData {
  form_template_id: string;
  form_data: Record<string, unknown>;
  status?: "draft" | "submitted";
}

export interface OnboardingApiErrorData {
  message?: string;
  errors?: Record<string, string[]>;
}

export interface OnboardingApiError {
  response: {
    status: number;
    data: OnboardingApiErrorData;
    retryAfterSeconds?: number;
  };
}

export interface OnboardingNationalityOption {
  code: string;
  name: string;
}

const onboardingUploadIdempotencyKeys = new WeakMap<
  File,
  Map<string, string>
>();

function getOnboardingUploadIdempotencyKey(
  file: File,
  submissionId: string,
  documentType: string,
  documentSubtype?: string
): string {
  const operation = JSON.stringify([
    submissionId,
    documentType,
    documentSubtype ?? "",
  ]);
  const fileKeys = onboardingUploadIdempotencyKeys.get(file) ?? new Map();
  const existingKey = fileKeys.get(operation);
  if (existingKey) return existingKey;

  const key = createSecureRandomToken();
  fileKeys.set(operation, key);
  onboardingUploadIdempotencyKeys.set(file, fileKeys);
  return key;
}

async function parseErrorData(
  response: Response
): Promise<OnboardingApiErrorData> {
  return response.json().catch(() => ({ message: response.statusText }));
}

function parseValidationErrors(
  data: OnboardingApiErrorData
): Record<string, string[]> | undefined {
  const raw = data.errors;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, string[]>;
  }

  return undefined;
}

async function throwSubmissionHttpError(response: Response): Promise<never> {
  const data = await parseErrorData(response);
  const message =
    typeof data.message === "string" && data.message.length > 0
      ? data.message
      : "";
  const errors = parseValidationErrors(data);

  throw new ApiError(message, response.status, errors, response);
}

function buildOnboardingApiError(
  response: Response,
  data: OnboardingApiErrorData
): OnboardingApiError {
  const retryAfterHeader = response.headers.get("Retry-After");
  const retryAfterSeconds = retryAfterHeader
    ? Number.parseInt(retryAfterHeader, 10)
    : Number.NaN;

  return {
    response: {
      status: response.status,
      data,
      retryAfterSeconds: Number.isFinite(retryAfterSeconds)
        ? retryAfterSeconds
        : undefined,
    },
  };
}

function normalizeOnboardingTemplate(
  template: OnboardingFormTemplate
): OnboardingFormTemplate {
  return {
    ...template,
    title: template.title ?? template.name,
    step_number: template.step_number ?? template.sort_order,
  };
}

const onboardingEmployeeId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** A native credential uses the employee selected by the authenticated server. */
export async function fetchOnboardingEmploymentStart(
  expectedEmployeeId: string | null,
  signal: AbortSignal
): Promise<OnboardingEmploymentStart> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/onboarding/steps`, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    const error = await parseErrorData(response);
    throw buildOnboardingApiError(response, error);
  }

  const payload =
    (await response.json()) as Partial<OnboardingStepsResponse> | null;
  const progress = payload?.data;
  const start = progress?.employment_start;
  if (
    progress?.status === "pre_contract" &&
    (expectedEmployeeId === null
      ? typeof progress.employee_id === "string" &&
        onboardingEmployeeId.test(progress.employee_id)
      : progress.employee_id === expectedEmployeeId)
  ) {
    if (
      start?.status === "available" &&
      typeof start.date === "string" &&
      isValidIsoCalendarDate(start.date)
    ) {
      return { status: start.status, date: start.date };
    }
    if (
      (start?.status === "missing" || start?.status === "ambiguous") &&
      start.date === null
    ) {
      return { status: start.status, date: null };
    }
  }
  throw new ApiError("Invalid linked onboarding employment start");
}

/**
 * Get onboarding steps for current pre-contract user
 */
export async function fetchOnboardingSteps(): Promise<OnboardingStep[]> {
  const [templates, submissions] = await Promise.all([
    fetchOnboardingTemplates(),
    fetchOnboardingSubmissions(),
  ]);

  return [...templates]
    .sort((left, right) => left.sort_order - right.sort_order)
    .map((template, index) => {
      const submission =
        submissions.find((entry) => entry.form_template_id === template.id) ??
        null;

      return {
        step_number: index + 1,
        title: template.title ?? template.name,
        description: template.description ?? undefined,
        template_id: template.id,
        is_required: template.is_required,
        is_completed:
          submission !== null &&
          ["submitted", "approved"].includes(submission.status),
        submission,
      };
    });
}

/**
 * List onboarding form templates for the current employee
 */
export async function fetchOnboardingTemplates(): Promise<
  OnboardingFormTemplate[]
> {
  const url = `${apiConfig.baseUrl}/v1/onboarding/templates`;
  const response = await apiFetch(url, {
    method: "GET",
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const data = await response.json().catch(() => ({ data: [] }));
  if (!Array.isArray(data.data)) {
    throw new Error("Failed to parse onboarding templates response");
  }

  return data.data.map(normalizeOnboardingTemplate);
}

/**
 * Get onboarding form template
 */
export async function fetchOnboardingTemplate(
  templateId: string
): Promise<OnboardingFormTemplate> {
  const url = `${apiConfig.baseUrl}/v1/onboarding/templates/${templateId}`;
  const response = await apiFetch(url, {
    method: "GET",
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const data = await response.json().catch(() => ({ data: null }));
  if (!data.data) {
    throw new Error("Failed to parse onboarding template response");
  }
  return normalizeOnboardingTemplate(data.data);
}

/**
 * List allowed nationality options for onboarding forms.
 */
export async function fetchOnboardingNationalityOptions(): Promise<
  OnboardingNationalityOption[]
> {
  const url = `${apiConfig.baseUrl}/v1/onboarding/nationalities`;
  const response = await apiFetch(url, {
    method: "GET",
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const data: { data: unknown } = await response
    .json()
    .catch(() => ({ data: [] as unknown[] }));
  if (!Array.isArray(data.data)) {
    throw new Error("Failed to parse onboarding nationalities response");
  }

  return data.data
    .filter(
      (entry): entry is { code: string; name: string } =>
        typeof entry?.code === "string" &&
        typeof entry?.name === "string" &&
        entry.code.length > 0 &&
        entry.name.length > 0
    )
    .map((entry) => ({
      code: entry.code.toUpperCase(),
      name: entry.name,
    }));
}

/**
 * List onboarding form submissions for the current employee
 */
export async function fetchOnboardingSubmissions(): Promise<
  OnboardingSubmission[]
> {
  const url = `${apiConfig.baseUrl}/v1/onboarding/submissions`;
  const response = await apiFetch(url, {
    method: "GET",
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const data = await response.json().catch(() => ({ data: [] }));
  if (!Array.isArray(data.data)) {
    throw new Error("Failed to parse onboarding submissions response");
  }

  return data.data;
}

/**
 * Submit onboarding form
 */
export async function createOnboardingSubmission(
  data: OnboardingSubmissionData
): Promise<OnboardingSubmission> {
  if (!data.form_template_id) {
    throw new Error("Missing onboarding form template identifier");
  }

  const url = `${apiConfig.baseUrl}/v1/onboarding/submissions`;
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      form_template_id: data.form_template_id,
      form_data: data.form_data,
      status: data.status,
    }),
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const result = await response.json();
  return result.data;
}

/**
 * Update onboarding submission (legacy helper)
 */
export async function updateOnboardingSubmission(
  submissionId: string,
  data: Partial<OnboardingSubmissionData>
): Promise<OnboardingSubmission> {
  const url = `${apiConfig.baseUrl}/v1/onboarding/submissions/${submissionId}`;
  const response = await apiFetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const result = await response.json();
  return result.data;
}

/**
 * Upload file to onboarding submission (legacy helper)
 */
export async function uploadOnboardingFile(
  submissionId: string,
  file: File,
  documentType: string,
  documentSubtype?: string
): Promise<{ id: string; filename: string }> {
  const url = `${apiConfig.baseUrl}/v1/onboarding/submissions/${submissionId}/files`;

  const formData = new FormData();
  formData.append("file", file);
  formData.append(
    "idempotency_key",
    getOnboardingUploadIdempotencyKey(
      file,
      submissionId,
      documentType,
      documentSubtype
    )
  );
  formData.append("document_type", documentType);
  if (documentSubtype) {
    formData.append("document_subtype", documentSubtype);
  }

  const response = await apiFetch(url, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const data = await response.json().catch(() => ({ data: null }));
  if (!data.data) {
    throw new Error("Failed to parse file upload response");
  }
  return data.data;
}

export async function deleteOnboardingFile(
  submissionId: string,
  fileId: string
): Promise<void> {
  const url = `${apiConfig.baseUrl}/v1/onboarding/submissions/${submissionId}/files/${fileId}`;

  const response = await apiFetch(url, {
    method: "DELETE",
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }
}

/**
 * Approve onboarding submission (HR only)
 */
export async function approveOnboardingSubmission(
  submissionId: string
): Promise<OnboardingSubmission> {
  const url = `${apiConfig.baseUrl}/v1/onboarding-review/submissions/${submissionId}/approve`;
  const response = await apiFetch(url, {
    method: "POST",
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const data = await response.json().catch(() => ({ data: null }));
  if (!data.data) {
    throw new Error("Failed to parse approval response");
  }
  return data.data;
}

/**
 * Reject onboarding submission (HR only)
 */
export async function rejectOnboardingSubmission(
  submissionId: string,
  reason: string
): Promise<OnboardingSubmission> {
  const url = `${apiConfig.baseUrl}/v1/onboarding-review/submissions/${submissionId}/reject`;
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ reason }),
  });

  if (!response.ok) {
    await throwSubmissionHttpError(response);
  }

  const data = await response.json().catch(() => ({ data: null }));
  if (!data.data) {
    throw new Error("Failed to parse rejection response");
  }
  return data.data;
}
