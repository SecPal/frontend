// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expectTypeOf, it } from "vitest";
import type {
  CreateCustomerRequest,
  Customer,
  CustomerTransactionalEditRequest,
  CustomerTransactionalEditResult,
  CustomerWithEstablishments,
  UpdateCustomerRequest,
} from "./customers";

describe("generated customer API types", () => {
  it("uses flat customer data for reads and writes", () => {
    expectTypeOf<Customer>().not.toHaveProperty("legal_entity_id");
    expectTypeOf<CreateCustomerRequest>().not.toHaveProperty("legal_entity_id");
    expectTypeOf<UpdateCustomerRequest>().not.toHaveProperty("legal_entity_id");
    expectTypeOf<Customer["customer_establishments"]>().toEqualTypeOf<
      CustomerWithEstablishments["customer_establishments"] | undefined
    >();
  });

  it("requires a complete desired relationship collection for transactional writes", () => {
    expectTypeOf<CustomerTransactionalEditRequest>()
      .toHaveProperty("customer")
      .not.toBeUndefined();
    expectTypeOf<CustomerTransactionalEditRequest>()
      .toHaveProperty("customer_establishments")
      .not.toBeUndefined();
    expectTypeOf<CustomerTransactionalEditResult>()
      .toHaveProperty("customer_establishments")
      .not.toBeUndefined();
  });
});
