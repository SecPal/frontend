// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { components } from "./flatResources.generated";

type Schemas = components["schemas"];

export type Customer = Schemas["Customer"];
export type CustomerWithEstablishments = Customer &
  Required<Pick<Customer, "customer_establishments">>;
export type CreateCustomerRequest = Schemas["CustomerCreateRequest"];
export type EstablishmentLookup = Pick<Schemas["Establishment"], "id" | "name">;
export type CustomerLookup = Pick<Customer, "id" | "name">;
export type CustomerEstablishment = Schemas["CustomerEstablishment"];
export type CreateCustomerEstablishmentRequest =
  Schemas["CustomerEstablishmentCreateRequest"];
export type UpdateCustomerEstablishmentRequest =
  Schemas["CustomerEstablishmentUpdateRequest"];
export type Address = Schemas["Address"];
export type Contact = Schemas["Contact"];
export type UpdateCustomerRequest = Schemas["CustomerUpdateRequest"];
export type CustomerTransactionalEditRequest =
  Schemas["CustomerTransactionalEditRequest"];
export type CustomerTransactionalEditResult =
  Schemas["CustomerTransactionalEditResult"];
export type StrongEntityTag = Schemas["StrongEntityTag"];
