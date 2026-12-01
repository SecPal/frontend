// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { components, operations } from "./flatResources.generated";

type Schemas = components["schemas"];

export type Employee = Schemas["Employee"];
export type EmployeeStatus = Schemas["EmployeeStatus"];
export type EmployeeBwrStatus = NonNullable<Employee["bwr_status"]>;
export type EmployeeEmergencyContact = Schemas["EmployeeEmergencyContactEntry"];
export type EmployeeAddressInput = Schemas["EmployeeAddressInput"];
export type EmployeeAddress = Schemas["EmployeeAddress"];
export type EmployeeOnboardingWorkflowStatus =
  Schemas["OnboardingWorkflowStatus"];
export type EmployeeFormData = Schemas["EmployeeCreateRequest"];
export type EmployeeUpdateRequest = Schemas["EmployeeUpdateRequest"];

type EmployeeCollection = Schemas["EmployeeCollectionResponse"];
export type EmployeeListResponse = Pick<EmployeeCollection, "data"> & {
  meta: Pick<
    EmployeeCollection["meta"],
    "current_page" | "last_page" | "per_page" | "total" | "from" | "to"
  >;
};

export interface ValidationErrorResponse {
  message: string;
  errors: Record<string, string[]>;
}

export type EmployeeFilters = NonNullable<
  operations["listEmployees"]["parameters"]["query"]
>;
