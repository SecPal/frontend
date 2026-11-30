// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { components } from "@/types/api/flatResources.generated";

type Establishment = components["schemas"]["Establishment"];

export function establishmentFixture(
  overrides: Partial<Establishment> = {}
): Establishment {
  return {
    id: "est-1",
    name: "Berlin",
    code: null,
    address: {
      street: "Example Street",
      house_number: "1",
      postal_code: "10115",
      city: "Berlin",
      country: "DE",
    },
    closed_at: null,
    ...overrides,
  };
}
