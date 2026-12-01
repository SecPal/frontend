// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect } from "react";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { useResourceRead } from "@/hooks/useResourceRead";
import { useMayRequestEstablishmentData } from "@/hooks/useMayRequestEstablishmentData";
import { listCustomerLookups } from "@/services/customerDomainApi";
import { listEstablishments } from "@/services/establishmentApi";
import { Field, FieldError, FieldLabel } from "@/ui";

interface SiteRelationship {
  customer_id: string;
  establishment_id: string;
}

interface SiteAssignmentFieldsProps {
  value: SiteRelationship;
  existing?: SiteRelationship & { customerName?: string };
  fixedCustomerId?: string;
  onChange: (selection: SiteRelationship) => void;
  onReadyChange: (ready: boolean) => void;
  errors: Record<string, string[]>;
}

export function SiteAssignmentFields({
  value,
  existing,
  fixedCustomerId,
  onChange,
  onReadyChange,
  errors,
}: SiteAssignmentFieldsProps) {
  const { _ } = useLingui();
  const canListEstablishments = useMayRequestEstablishmentData();
  const readEstablishments = useCallback(
    (signal: AbortSignal) =>
      canListEstablishments ? listEstablishments(signal) : Promise.resolve([]),
    [canListEstablishments]
  );
  const establishments = useResourceRead(readEstablishments);
  const availableEstablishments =
    establishments.status === "ready"
      ? establishments.value.filter((item) => item.closed_at === null)
      : [];
  const selectedEstablishmentAvailable = availableEstablishments.some(
    (item) => item.id === value.establishment_id
  );
  const lookupEstablishment = selectedEstablishmentAvailable
    ? value.establishment_id
    : null;
  const readCustomers = useCallback(
    (signal: AbortSignal) =>
      lookupEstablishment
        ? listCustomerLookups(lookupEstablishment, signal)
        : Promise.resolve([]),
    [lookupEstablishment]
  );
  const customers = useResourceRead(readCustomers);
  const authorizedCustomers =
    customers.status === "ready" ? customers.value : [];
  const selectableCustomers = fixedCustomerId
    ? authorizedCustomers.filter((item) => item.id === fixedCustomerId)
    : authorizedCustomers;
  const keepExisting =
    existing !== undefined &&
    existing.establishment_id === value.establishment_id &&
    existing.customer_id === value.customer_id;
  function canSelectCustomer(customerId: string): boolean {
    return (
      (existing?.establishment_id === value.establishment_id &&
        existing.customer_id === customerId) ||
      (selectedEstablishmentAvailable &&
        selectableCustomers.some((item) => item.id === customerId))
    );
  }
  const ready = canSelectCustomer(value.customer_id);

  useEffect(() => onReadyChange(ready), [onReadyChange, ready]);

  function changeEstablishment(establishmentId: string) {
    const keepsRelationship = establishmentId === existing?.establishment_id;
    onReadyChange(keepsRelationship);
    onChange({
      establishment_id: establishmentId,
      customer_id: keepsRelationship
        ? existing.customer_id
        : (fixedCustomerId ?? ""),
    });
  }

  function changeCustomer(customerId: string) {
    onReadyChange(canSelectCustomer(customerId));
    onChange({ ...value, customer_id: customerId });
  }

  return (
    <>
      <Field>
        <FieldLabel htmlFor="site-establishment">
          <Trans>Establishment</Trans>
        </FieldLabel>
        <select
          id="site-establishment"
          className="rounded-md border bg-background p-2"
          value={value.establishment_id}
          aria-invalid={Boolean(errors.establishment_id?.length) || undefined}
          aria-describedby={
            errors.establishment_id?.length
              ? "site-establishment-error"
              : undefined
          }
          onChange={(event) => changeEstablishment(event.target.value)}
          disabled={availableEstablishments.length === 0}
          required
        >
          <option value="">{_(msg`Select establishment`)}</option>
          {existing &&
            !availableEstablishments.some(
              (item) => item.id === existing.establishment_id
            ) && (
              <option value={existing.establishment_id}>
                {_(msg`Current establishment`)}
              </option>
            )}
          {availableEstablishments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {errors.establishment_id?.length && (
          <FieldError id="site-establishment-error">
            {errors.establishment_id[0]}
          </FieldError>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor="site-customer">
          <Trans>Customer</Trans>
        </FieldLabel>
        <select
          id="site-customer"
          className="rounded-md border bg-background p-2"
          value={value.customer_id}
          aria-invalid={Boolean(errors.customer_id?.length) || undefined}
          aria-describedby={
            errors.customer_id?.length ? "site-customer-error" : undefined
          }
          onChange={(event) => changeCustomer(event.target.value)}
          disabled={
            Boolean(fixedCustomerId) || selectableCustomers.length === 0
          }
          required
        >
          <option value="">{_(msg`Select customer`)}</option>
          {keepExisting &&
            !selectableCustomers.some(
              (item) => item.id === existing.customer_id
            ) && (
              <option value={existing.customer_id}>
                {existing.customerName ?? _(msg`Current customer`)}
              </option>
            )}
          {selectableCustomers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {errors.customer_id?.length && (
          <FieldError id="site-customer-error">
            {errors.customer_id[0]}
          </FieldError>
        )}
      </Field>
      {!keepExisting && (
        <div className="text-sm text-muted-foreground">
          {establishments.status === "unavailable" && (
            <p role="alert">
              <Trans>Establishment options are unavailable.</Trans>
            </p>
          )}
          {customers.status === "unavailable" && (
            <p role="alert">
              <Trans>Customer options are unavailable.</Trans>
            </p>
          )}
          {establishments.status === "ready" &&
            availableEstablishments.length === 0 && (
              <p>
                <Trans>No active establishments are visible.</Trans>
              </p>
            )}
          {selectedEstablishmentAvailable &&
            customers.status === "ready" &&
            selectableCustomers.length === 0 && (
              <p>
                <Trans>
                  No eligible customers are visible for this establishment.
                </Trans>
              </p>
            )}
        </div>
      )}
    </>
  );
}
