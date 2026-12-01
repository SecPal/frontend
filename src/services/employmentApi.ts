// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildApiUrl } from "@/config";
import type { components } from "@/types/api/flatResources.generated";
import { createAuthApiError, parseJsonResponse } from "./authApiShared";
import { apiFetch } from "./csrf";

type Schemas = components["schemas"];

async function parsePersonnelResponse<T>(response: Response): Promise<T> {
  const operation = "Personnel data unavailable";
  if (!response.ok) throw await createAuthApiError(response, operation);
  return parseJsonResponse<T>(response, operation);
}

export async function listEmploymentPeriods(
  employeeId: string,
  signal: AbortSignal
): Promise<Schemas["EmploymentPeriod"][]> {
  const response = await apiFetch(
    buildApiUrl(
      `/v1/employees/${encodeURIComponent(employeeId)}/employment-periods`
    ),
    {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    }
  );

  const periods =
    await parsePersonnelResponse<Schemas["EmploymentPeriod"][]>(response);
  if (!Array.isArray(periods)) throw new Error("Invalid employment periods");
  return periods;
}

export async function createEmploymentPeriod(
  employeeId: string,
  data: Schemas["EmploymentPeriodCreateRequest"],
  signal: AbortSignal
): Promise<Schemas["EmploymentPeriod"]> {
  const response = await apiFetch(
    buildApiUrl(
      `/v1/employees/${encodeURIComponent(employeeId)}/employment-periods`
    ),
    {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      signal,
    }
  );

  return parsePersonnelResponse(response);
}

export async function getApplicableEmploymentTerms(
  employeeId: string,
  periodId: string,
  effectiveAt: string,
  signal: AbortSignal
): Promise<Schemas["EmploymentTermsVersion"]> {
  const query = new URLSearchParams();
  query.set("effective_at", effectiveAt);
  const response = await apiFetch(
    buildApiUrl(
      `/v1/employees/${encodeURIComponent(employeeId)}/employment-periods/${encodeURIComponent(periodId)}/applicable-terms?${query}`
    ),
    {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    }
  );

  return parsePersonnelResponse(response);
}

export async function getEffectiveEstablishmentAssignment(
  employeeId: string,
  effectiveAt: string,
  signal: AbortSignal
): Promise<Schemas["EmployeeEstablishmentAssignment"]> {
  const query = new URLSearchParams();
  query.set("effective_at", effectiveAt);
  const response = await apiFetch(
    buildApiUrl(
      `/v1/employees/${encodeURIComponent(employeeId)}/establishment-assignments?${query}`
    ),
    {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    }
  );

  return parsePersonnelResponse(response);
}

export async function createEstablishmentAssignment(
  employeeId: string,
  data: Schemas["EmployeeEstablishmentAssignmentCreateRequest"],
  signal: AbortSignal
): Promise<Schemas["EmployeeEstablishmentAssignment"]> {
  const response = await apiFetch(
    buildApiUrl(
      `/v1/employees/${encodeURIComponent(employeeId)}/establishment-assignments`
    ),
    {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      signal,
    }
  );

  return parsePersonnelResponse(response);
}

export async function listPersonnelEvidence(
  employeeId: string,
  signal: AbortSignal
): Promise<Schemas["PersonnelEvidence"][]> {
  const response = await apiFetch(
    buildApiUrl(
      `/v1/employees/${encodeURIComponent(employeeId)}/personnel-evidence`
    ),
    {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    }
  );

  const evidence =
    await parsePersonnelResponse<Schemas["PersonnelEvidence"][]>(response);
  if (!Array.isArray(evidence)) throw new Error("Invalid personnel evidence");
  return evidence;
}

export async function downloadPersonnelEvidence(
  employeeId: string,
  evidenceId: string,
  signal: AbortSignal
): Promise<Blob> {
  const response = await apiFetch(
    buildApiUrl(
      `/v1/employees/${encodeURIComponent(employeeId)}/personnel-evidence/${encodeURIComponent(evidenceId)}/download`
    ),
    {
      cache: "no-store",
      signal,
    }
  );
  if (!response.ok)
    throw await createAuthApiError(response, "Document download unavailable");
  return response.blob();
}
