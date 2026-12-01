// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildApiUrl } from "@/config";
import type { components } from "@/types/api/flatResources.generated";
import { createAuthApiError, parseJsonResponse } from "./authApiShared";
import { apiFetch } from "./csrf";

type Schemas = components["schemas"];

async function personnelRequest<T>(
  employeeId: string,
  path: string,
  signal: AbortSignal,
  body?: object
): Promise<T> {
  const operation = "Personnel data unavailable";
  const response = await apiFetch(
    buildApiUrl("/v1/employees/" + encodeURIComponent(employeeId) + path),
    {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(body && { "Content-Type": "application/json" }),
      },
      method: body ? "POST" : "GET",
      body: body && JSON.stringify(body),
      signal,
    }
  );

  if (!response.ok) throw await createAuthApiError(response, operation);
  return parseJsonResponse<T>(response, operation);
}

export async function listEmploymentPeriods(
  employeeId: string,
  signal: AbortSignal
): Promise<Schemas["EmploymentPeriod"][]> {
  const periods = await personnelRequest<Schemas["EmploymentPeriod"][]>(
    employeeId,
    "/employment-periods",
    signal
  );
  if (!Array.isArray(periods)) throw new Error("Invalid employment periods");
  return periods;
}

export function createEmploymentPeriod(
  employeeId: string,
  data: Schemas["EmploymentPeriodCreateRequest"],
  signal: AbortSignal
): Promise<Schemas["EmploymentPeriod"]> {
  return personnelRequest(employeeId, "/employment-periods", signal, data);
}

export function getApplicableEmploymentTerms(
  employeeId: string,
  periodId: string,
  effectiveAt: string,
  signal: AbortSignal
): Promise<Schemas["EmploymentTermsVersion"]> {
  const query = new URLSearchParams({ effective_at: effectiveAt });
  return personnelRequest(
    employeeId,
    "/employment-periods/" +
      encodeURIComponent(periodId) +
      "/applicable-terms?" +
      query,
    signal
  );
}

export function getEffectiveEstablishmentAssignment(
  employeeId: string,
  effectiveAt: string,
  signal: AbortSignal
): Promise<Schemas["EmployeeEstablishmentAssignment"]> {
  const query = new URLSearchParams({ effective_at: effectiveAt });
  return personnelRequest(
    employeeId,
    "/establishment-assignments?" + query,
    signal
  );
}

export function createEstablishmentAssignment(
  employeeId: string,
  data: Schemas["EmployeeEstablishmentAssignmentCreateRequest"],
  signal: AbortSignal
): Promise<Schemas["EmployeeEstablishmentAssignment"]> {
  return personnelRequest(
    employeeId,
    "/establishment-assignments",
    signal,
    data
  );
}

export async function listPersonnelEvidence(
  employeeId: string,
  signal: AbortSignal
): Promise<Schemas["PersonnelEvidence"][]> {
  const evidence = await personnelRequest<Schemas["PersonnelEvidence"][]>(
    employeeId,
    "/personnel-evidence",
    signal
  );
  if (!Array.isArray(evidence)) throw new Error("Invalid personnel evidence");
  return evidence;
}

export async function downloadPersonnelEvidence(
  employeeId: string,
  evidenceId: string,
  signal: AbortSignal
): Promise<Blob> {
  const path =
    "/v1/employees/" +
    encodeURIComponent(employeeId) +
    "/personnel-evidence/" +
    encodeURIComponent(evidenceId) +
    "/download";
  const response = await apiFetch(buildApiUrl(path), {
    cache: "no-store",
    signal,
  });
  if (!response.ok)
    throw await createAuthApiError(response, "Document download unavailable");
  return response.blob();
}
