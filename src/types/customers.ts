// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Customer & Site Management Types
 * Generated from contracts/docs/openapi.yaml (Epic #210)
 */

import type { components, operations } from "./api/flatResources.generated";
import type {
  Address as ApiAddress,
  Contact as ApiContact,
  CreateCustomerRequest as ApiCreateCustomerRequest,
  Customer as ApiCustomer,
  UpdateCustomerRequest as ApiUpdateCustomerRequest,
} from "./api/customers";

// ============================================================================
// Common Schemas
// ============================================================================

export type Address = ApiAddress;
export type Contact = ApiContact;

// ============================================================================
// Customer
// ============================================================================

export type Customer = ApiCustomer;

export type SiteCustomer = Pick<
  Customer,
  "id" | "customer_number" | "name" | "billing_address" | "is_active"
>;

export type CreateCustomerRequest = ApiCreateCustomerRequest;
export type UpdateCustomerRequest = ApiUpdateCustomerRequest;

export interface CustomerFilters {
  search?: string;
  is_active?: boolean;
  page?: number;
  per_page?: number;
}

// ============================================================================
// Site (de: Objekt)
// ============================================================================

export type Site = components["schemas"]["Site"];
export type SiteType = Site["type"];
export type CreateSiteRequest = components["schemas"]["SiteCreateRequest"];
export type UpdateSiteRequest = components["schemas"]["SiteUpdateRequest"];
export type SiteFilters = NonNullable<
  operations["listSites"]["parameters"]["query"]
>;

// ============================================================================
// Cost Center
// ============================================================================

export interface CostCenter {
  id: string;
  site_id: string;
  code: string;
  name: string;
  activity_type?: string | null;
  description?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface CreateCostCenterRequest {
  code: string;
  name: string;
  activity_type?: string | null;
  description?: string | null;
  is_active?: boolean;
}

export interface UpdateCostCenterRequest {
  code?: string;
  name?: string;
  activity_type?: string | null;
  description?: string | null;
  is_active?: boolean;
}

export interface CostCenterFilters {
  search?: string;
  is_active?: boolean;
  activity_type?: string;
  active_only?: boolean;
  page?: number;
  per_page?: number;
}

// ============================================================================
// API Response Types
// ============================================================================

export interface PaginationMeta {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface ApiError {
  message: string;
  code?: string;
  errors?: Record<string, string[]>;
}
