// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Customer & Site Management API Services (Epic #210)
 *
 * This module provides API functions for Customer, Site, Assignment,
 * and CostCenter management. All 22 endpoints from contracts#71.
 */

import { apiFetch } from "./csrf";
import { apiConfig } from "../config";

/**
 * Formats validation errors from Laravel API into a readable error message
 */
function formatValidationErrors(error: {
  message?: string;
  errors?: Record<string, string[]>;
}): string {
  if (error.errors) {
    const validationEntries = Object.entries(error.errors);

    if (validationEntries.length > 0) {
      return validationEntries
        .map(
          ([field, messages]) =>
            `${field}: ${(messages as string[]).join(", ")}`
        )
        .join("\n");
    }
  }

  return error.message || "An error occurred";
}

/**
 * Handles API validation errors by creating an error object with attached errors
 * @param error - The error response from the API
 * @returns Error object with validation errors attached
 */
function handleApiValidationError(error: {
  message?: string;
  errors?: Record<string, string[]>;
}): Error & { errors?: Record<string, string[]> } {
  const errorObj = new Error(formatValidationErrors(error)) as Error & {
    errors?: Record<string, string[]>;
  };
  errorObj.errors = error.errors;
  return errorObj;
}

function neutralizeDuplicateError(
  response: Response,
  error: { code?: unknown }
): Error | null {
  return response.status === 409 || error.code === "DUPLICATE_RESOURCE"
    ? new Error("A matching record already exists.")
    : null;
}

import type {
  CustomerFilters,
  Site,
  CreateSiteRequest,
  UpdateSiteRequest,
  SiteFilters,
  CostCenter,
  CreateCostCenterRequest,
  UpdateCostCenterRequest,
  CostCenterFilters,
  PaginatedResponse,
} from "../types/customers";
import type {
  CreateCustomerRequest,
  Customer,
  CustomerWithEstablishments,
  CustomerTransactionalEditRequest,
  CustomerTransactionalEditResult,
  StrongEntityTag,
  UpdateCustomerRequest,
} from "@/types/api/customers";

// ============================================================================
// Customer API
// ============================================================================

/**
 * Lists customers with optional filters and pagination
 */
export async function listCustomers(
  filters?: CustomerFilters
): Promise<PaginatedResponse<Customer>> {
  const searchParams = new URLSearchParams();

  if (filters?.search) {
    searchParams.append("search", filters.search);
  }
  if (filters?.is_active !== undefined) {
    searchParams.append("is_active", filters.is_active ? "1" : "0");
  }
  if (filters?.page) {
    searchParams.append("page", filters.page.toString());
  }
  if (filters?.per_page) {
    searchParams.append("per_page", filters.per_page.toString());
  }

  const response = await apiFetch(
    `${apiConfig.baseUrl}/v1/customers?${searchParams.toString()}`
  );

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to list customers");
  }

  const data = (await response.json()) as PaginatedResponse<Customer>;
  return data;
}

/**
 * Gets a single customer by ID
 */
export async function getCustomer(id: string): Promise<Customer> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/customers/${id}`);

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to get customer");
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse customer response");
  }
  return data.data as Customer;
}

export interface CustomerEditSnapshot {
  customer: CustomerWithEstablishments;
  etag: StrongEntityTag;
}

export class CustomerTransactionalEditError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly errors?: Record<string, string[]>
  ) {
    super(message);
    this.name = "CustomerTransactionalEditError";
  }
}

function isStrongEntityTag(value: string | null): value is StrongEntityTag {
  return (
    value !== null &&
    value.length >= 2 &&
    value.startsWith('"') &&
    value.endsWith('"') &&
    Array.from(value.slice(1, -1)).every((character) => {
      const code = character.charCodeAt(0);
      return (
        code === 33 ||
        (code >= 35 && code <= 126) ||
        (code >= 128 && code <= 255)
      );
    })
  );
}

/**
 * Gets the complete customer representation and validator required for an
 * atomic customer edit.
 */
export async function getCustomerEditSnapshot(
  id: string
): Promise<CustomerEditSnapshot> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/customers/${id}`);

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to get customer");
  }

  const data = await response.json();
  const etag = response.headers.get("ETag");
  if (
    data.data?.id !== id ||
    !Array.isArray(data.data?.customer_establishments) ||
    !isStrongEntityTag(etag)
  ) {
    throw new Error("Failed to load customer edit snapshot");
  }

  return {
    customer: data.data as CustomerWithEstablishments,
    etag,
  };
}

/**
 * Atomically updates customer master data and the complete desired
 * customer-establishment assignment snapshot.
 */
export async function transactionallyEditCustomer(
  id: string,
  etag: StrongEntityTag,
  request: CustomerTransactionalEditRequest
): Promise<CustomerTransactionalEditResult> {
  const response = await apiFetch(
    `${apiConfig.baseUrl}/v1/customers/${id}/transactional-edit`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "If-Match": etag,
      },
      body: JSON.stringify(request),
    }
  );

  if (!response.ok) {
    const error: {
      message?: string;
      code?: unknown;
      errors?: Record<string, string[]>;
    } = await response.json().catch(() => ({ message: response.statusText }));
    throw new CustomerTransactionalEditError(
      formatValidationErrors(error),
      response.status,
      typeof error.code === "string" ? error.code : undefined,
      error.errors
    );
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse transactional customer edit response");
  }

  return data.data as CustomerTransactionalEditResult;
}

/**
 * Creates a new customer
 */
export async function createCustomer(
  customerData: CreateCustomerRequest
): Promise<Customer> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/customers`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(customerData),
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    const duplicateError = neutralizeDuplicateError(response, error);
    if (duplicateError) throw duplicateError;
    throw new Error(
      formatValidationErrors(error) || "Failed to create customer"
    );
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse customer response");
  }
  return data.data as Customer;
}

/**
 * Updates an existing customer
 */
export async function updateCustomer(
  id: string,
  customerData: UpdateCustomerRequest
): Promise<Customer> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/customers/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(customerData),
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));

    throw new Error(
      formatValidationErrors(error) || "Failed to update customer"
    );
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse customer response");
  }
  return data.data as Customer;
}

/**
 * Deletes a customer (soft delete)
 */
export async function deleteCustomer(id: string): Promise<void> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/customers/${id}`, {
    method: "DELETE",
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to delete customer");
  }
}

/**
 * Gets all sites for a specific customer
 */
export async function getCustomerSites(
  customerId: string,
  filters?: SiteFilters
): Promise<PaginatedResponse<Site>> {
  const searchParams = new URLSearchParams();

  if (filters?.search) {
    searchParams.append("search", filters.search);
  }
  if (filters?.is_active !== undefined) {
    searchParams.append("is_active", filters.is_active ? "1" : "0");
  }
  if (filters?.type) {
    searchParams.append("type", filters.type);
  }
  if (filters?.page) {
    searchParams.append("page", filters.page.toString());
  }
  if (filters?.per_page) {
    searchParams.append("per_page", filters.per_page.toString());
  }

  const response = await apiFetch(
    `${apiConfig.baseUrl}/v1/customers/${customerId}/sites?${searchParams.toString()}`
  );

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to list customer sites");
  }

  const data = (await response.json()) as PaginatedResponse<Site>;
  return data;
}

// ============================================================================
// Site API
// ============================================================================

/**
 * Lists all sites with optional filters and pagination
 */
export async function listSites(
  filters?: SiteFilters
): Promise<PaginatedResponse<Site>> {
  const searchParams = new URLSearchParams();

  if (filters?.search) {
    searchParams.append("search", filters.search);
  }
  if (filters?.is_active !== undefined) {
    searchParams.append("is_active", filters.is_active ? "1" : "0");
  }
  if (filters?.customer_id) {
    searchParams.append("customer_id", filters.customer_id.toString());
  }
  if (filters?.establishment_id)
    searchParams.append("establishment_id", filters.establishment_id);
  if (filters?.type) {
    searchParams.append("type", filters.type);
  }
  if (filters?.page) {
    searchParams.append("page", filters.page.toString());
  }
  if (filters?.per_page) {
    searchParams.append("per_page", filters.per_page.toString());
  }

  const response = await apiFetch(
    `${apiConfig.baseUrl}/v1/sites?${searchParams.toString()}`
  );

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to list sites");
  }

  const data = (await response.json()) as PaginatedResponse<Site>;
  return data;
}

/**
 * Gets a single site by ID
 */
export async function getSite(id: string): Promise<Site> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/sites/${id}`);

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to get site");
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse site response");
  }
  return data.data as Site;
}

/**
 * Creates a new site
 */
export async function createSite(siteData: CreateSiteRequest): Promise<Site> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/sites`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(siteData),
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw handleApiValidationError(error);
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse site response");
  }
  return data.data as Site;
}

/**
 * Updates an existing site
 */
export async function updateSite(
  id: string,
  siteData: UpdateSiteRequest
): Promise<Site> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/sites/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(siteData),
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw handleApiValidationError(error);
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse site response");
  }
  return data.data as Site;
}

/**
 * Deletes a site (soft delete)
 */
export async function deleteSite(id: string): Promise<void> {
  const response = await apiFetch(`${apiConfig.baseUrl}/v1/sites/${id}`, {
    method: "DELETE",
  });

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to delete site");
  }
}

/**
 * Gets all cost centers for a specific site
 */
export async function getSiteCostCenters(
  siteId: string,
  filters?: CostCenterFilters
): Promise<PaginatedResponse<CostCenter>> {
  const searchParams = new URLSearchParams();

  if (filters?.search) {
    searchParams.append("search", filters.search);
  }
  if (filters?.is_active !== undefined) {
    searchParams.append("is_active", filters.is_active ? "1" : "0");
  }
  if (filters?.activity_type) {
    searchParams.append("activity_type", filters.activity_type);
  }
  if (filters?.page) {
    searchParams.append("page", filters.page.toString());
  }
  if (filters?.per_page) {
    searchParams.append("per_page", filters.per_page.toString());
  }

  const response = await apiFetch(
    `/v1/sites/${siteId}/cost-centers?${searchParams.toString()}`
  );

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to list cost centers");
  }

  const data = (await response.json()) as PaginatedResponse<CostCenter>;
  return data;
}

// ============================================================================
// Cost Center API
// ============================================================================

/**
 * Creates a new cost center
 */
export async function createCostCenter(
  siteId: string,
  costCenterData: CreateCostCenterRequest
): Promise<CostCenter> {
  const response = await apiFetch(
    `${apiConfig.baseUrl}/v1/sites/${siteId}/cost-centers`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(costCenterData),
    }
  );

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to create cost center");
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse cost center response");
  }
  return data.data as CostCenter;
}

/**
 * Updates an existing cost center
 */
export async function updateCostCenter(
  siteId: string,
  id: string,
  costCenterData: UpdateCostCenterRequest
): Promise<CostCenter> {
  const response = await apiFetch(
    `${apiConfig.baseUrl}/v1/sites/${siteId}/cost-centers/${id}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(costCenterData),
    }
  );

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to update cost center");
  }

  const data = await response.json();
  if (!data.data) {
    throw new Error("Failed to parse cost center response");
  }
  return data.data as CostCenter;
}

/**
 * Deletes a cost center
 */
export async function deleteCostCenter(
  siteId: string,
  id: string
): Promise<void> {
  const response = await apiFetch(
    `${apiConfig.baseUrl}/v1/sites/${siteId}/cost-centers/${id}`,
    {
      method: "DELETE",
    }
  );

  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ message: response.statusText }));
    throw new Error(error.message || "Failed to delete cost center");
  }
}
