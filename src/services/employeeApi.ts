// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  Employee,
  EmployeeFilters,
  EmployeeFormData,
  EmployeeListResponse,
  EmployeeUpdateRequest,
  ValidationErrorResponse,
} from "@/types/api";
import { apiConfig } from "../config";
import { apiFetch } from "./csrf";
import { ApiError } from "./ApiError";
import { parseJsonResponse } from "./authApiShared";

export interface ConfirmEmployeeOnboardingPayload {
  notes?: string;
}

interface ApiErrorPayload {
  message?: string;
  errors?: Record<string, string[]> | string[];
}

function normalizeApiErrorErrors(
  errors: ApiErrorPayload["errors"]
): ValidationErrorResponse["errors"] | undefined {
  if (Array.isArray(errors)) {
    return errors.length > 0 ? { general: errors } : undefined;
  }

  if (errors && typeof errors === "object") {
    return errors;
  }

  return undefined;
}

/**
 * Fetch paginated list of employees
 */
export async function fetchEmployees(
  filters?: EmployeeFilters
): Promise<EmployeeListResponse> {
  const params = new URLSearchParams();

  if (filters?.status) params.append("status", filters.status);
  if (filters?.establishment_id)
    params.append("establishment_id", filters.establishment_id);
  if (filters?.search) params.append("search", filters.search);
  if (filters?.page) params.append("page", filters.page.toString());
  if (filters?.per_page) params.append("per_page", filters.per_page.toString());

  const url = `${apiConfig.baseUrl}/v1/employees?${params.toString()}`;
  const response = await apiFetch(url, {
    method: "GET",
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new ApiError(
      error.message || "Failed to fetch employees",
      response.status,
      response
    );
  }

  const data = await parseJsonResponse<EmployeeListResponse>(
    response,
    "Employee list unavailable"
  );
  if (!Array.isArray(data?.data) || !data.meta) {
    throw new ApiError("Failed to parse employees list response");
  }
  return data;
}

/**
 * Fetch single employee by ID
 */
export async function fetchEmployee(id: string): Promise<Employee> {
  const url = `${apiConfig.baseUrl}/v1/employees/${id}`;
  const response = await apiFetch(url, {
    method: "GET",
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new ApiError(
      error.message || "Failed to fetch employee",
      response.status,
      response
    );
  }

  const data = await response.json().catch(() => ({ data: null }));
  if (!data.data) {
    throw new ApiError("Failed to parse employee response");
  }
  return data.data;
}

/**
 * Create new employee
 */
export async function createEmployee(
  employee: EmployeeFormData
): Promise<Employee> {
  const url = `${apiConfig.baseUrl}/v1/employees`;
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(employee),
  });

  if (!response.ok) {
    // Try to parse validation errors (422) or other JSON errors
    const error: Partial<ValidationErrorResponse> = await response
      .json()
      .catch(() => ({
        message: response.statusText,
        errors: {},
      }));

    // Handle Laravel validation errors (422)
    if (response.status === 422 && error.errors) {
      // Format validation errors for display
      const errorMessages = Object.entries(error.errors)
        .map(([field, messages]: [string, string[]]) => {
          const fieldName = field.replace(/_/g, " ");
          return `${fieldName}: ${Array.isArray(messages) ? messages.join(", ") : messages}`;
        })
        .join("; ");
      throw new ApiError(
        errorMessages || error.message || "Validation failed",
        response.status,
        Object.keys(error.errors).length > 0 ? error.errors : undefined,
        response
      );
    }

    throw new ApiError(
      error.message || "Failed to create employee",
      response.status,
      response
    );
  }

  const data = await response.json().catch((err) => {
    if (import.meta.env.DEV) {
      console.error("Failed to parse employee response:", err);
      console.error("Response status:", response.status);
      console.error(
        "Response headers:",
        Array.from(response.headers.entries())
      );
    }
    return { data: null };
  });

  if (!data.data) {
    throw new ApiError(
      `API returned status ${response.status} but response has no 'data' field. Check console for details.`,
      response.status,
      response
    );
  }
  return data.data;
}

/**
 * Update existing employee
 */
export async function updateEmployee(
  id: string,
  employee: EmployeeUpdateRequest
): Promise<Employee> {
  const url = `${apiConfig.baseUrl}/v1/employees/${id}`;
  const response = await apiFetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(employee),
  });

  if (!response.ok) {
    const error: ApiErrorPayload = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new ApiError(
      error.message || "Failed to update employee",
      response.status,
      normalizeApiErrorErrors(error.errors),
      response
    );
  }

  const data = await response.json().catch(() => ({ data: null }));
  if (!data.data) {
    throw new ApiError("Failed to parse employee response");
  }
  return data.data;
}

/**
 * Delete employee (soft delete)
 */
export async function deleteEmployee(id: string): Promise<void> {
  const url = `${apiConfig.baseUrl}/v1/employees/${id}`;
  const response = await apiFetch(url, {
    method: "DELETE",
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new ApiError(
      error.message || "Failed to delete employee",
      response.status,
      response
    );
  }
}

/**
 * Confirm onboarding dossier for a pre-contract employee.
 */
export async function confirmEmployeeOnboarding(
  id: string,
  payload?: ConfirmEmployeeOnboardingPayload
): Promise<Employee> {
  const url = `${apiConfig.baseUrl}/v1/onboarding-review/employees/${id}/confirm`;
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload ?? {}),
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new ApiError(
      error.message || "Failed to confirm onboarding",
      response.status,
      response
    );
  }

  const data = await response.json().catch(() => ({ data: null }));
  if (!data.data) {
    throw new ApiError("Failed to parse employee response");
  }
  return data.data;
}
