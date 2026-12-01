// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildApiUrl } from "@/config";
import type { operations } from "@/types/api/flatResources.generated";
import { createAuthApiError, parseJsonResponse } from "./authApiShared";
import { apiFetch } from "./csrf";

type Establishment =
  operations["getEstablishment"]["responses"][200]["content"]["application/json"];

type Establishments =
  operations["listEstablishments"]["responses"][200]["content"]["application/json"];

export async function listEstablishments(
  signal: AbortSignal
): Promise<Establishments> {
  const operation = "Establishment catalog unavailable";
  const response = await apiFetch(buildApiUrl("/v1/establishments"), {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw await createAuthApiError(response, operation);
  const catalog = await parseJsonResponse<Establishments>(response, operation);
  if (!Array.isArray(catalog)) throw new Error(operation);
  return catalog;
}

export async function getEstablishment(
  id: string,
  signal: AbortSignal
): Promise<Establishment> {
  const operation = "Establishment details unavailable";
  const response = await apiFetch(
    buildApiUrl("/v1/establishments/" + encodeURIComponent(id)),
    { headers: { Accept: "application/json" }, cache: "no-store", signal }
  );
  if (!response.ok) throw await createAuthApiError(response, operation);
  return parseJsonResponse(response, operation);
}
