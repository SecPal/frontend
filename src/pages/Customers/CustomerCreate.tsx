// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useNavigate } from "react-router";
import { msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useLingui } from "@lingui/react";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Input } from "@/ui/input";
import {
  Alert,
  AlertDescription,
  Field,
  FieldGroup,
  FieldLabel,
  CustomerSiteFormCheckboxField as FormCheckboxField,
  CustomerSitePageTitle as PageTitle,
} from "@/ui";
import { AddressAutocompleteFields } from "@/components/AddressAutocompleteFields";
import { AddressCountryField } from "@/components/AddressCountryField";
import { emptyBusinessAddress } from "@/lib/businessAddress";
import type { CreateCustomerRequest } from "@/types/api/customers";
import { createCustomer } from "../../services/customersApi";

function optional(value: string): string | null {
  return value.trim() || null;
}

export default function CustomerCreate() {
  const navigate = useNavigate();
  const { _ } = useLingui();
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [form, setForm] = useState<CreateCustomerRequest>({
    name: "",
    vat_id: null,
    billing_address: emptyBusinessAddress,
    is_active: true,
  });
  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    setSaving(true);
    try {
      const customer = await createCustomer({
        ...form,
        name: form.name.trim(),
        vat_id: optional(form.vat_id ?? ""),
      });
      navigate(`/customers/${customer.id}`);
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : _(msg`Failed to create customer`)
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <PageTitle className="mb-6">
        <Trans>New Customer</Trans>
      </PageTitle>
      {submitError && (
        <Alert className="mb-4 border-destructive/30 bg-destructive/10 text-foreground">
          <AlertDescription className="text-destructive">
            {submitError}
          </AlertDescription>
        </Alert>
      )}
      <form onSubmit={handleSubmit} className="space-y-6">
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="customer-name">
              <Trans>Customer Name</Trans> *
            </FieldLabel>
            <Input
              id="customer-name"
              required
              autoComplete="organization"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
            />
          </Field>
        </FieldGroup>
        <section aria-labelledby="billing-address-heading">
          <PageTitle id="billing-address-heading" level={2} className="mb-4">
            <Trans>Billing Address</Trans>
          </PageTitle>
          <FieldGroup>
            <AddressAutocompleteFields
              address={form.billing_address}
              fieldIdPrefix="customer"
              required
              onChange={(field, value) =>
                setForm((current) => ({
                  ...current,
                  billing_address: {
                    ...current.billing_address,
                    [field]: value,
                  },
                }))
              }
            />
            <Field>
              <FieldLabel htmlFor="customer-vat-id">
                <Trans>VAT ID</Trans>
              </FieldLabel>
              <Input
                id="customer-vat-id"
                maxLength={32}
                value={form.vat_id ?? ""}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    vat_id: event.target.value,
                  }))
                }
              />
            </Field>
            <AddressCountryField
              name="country"
              value={form.billing_address.country}
              required
              onChange={(country) =>
                setForm((current) => ({
                  ...current,
                  billing_address: { ...current.billing_address, country },
                }))
              }
            />
          </FieldGroup>
        </section>

        <FormCheckboxField>
          <Checkbox
            id="customer-is-active"
            checked={form.is_active === true}
            onCheckedChange={(checked) =>
              setForm((current) => ({
                ...current,
                is_active: checked === true,
              }))
            }
          />
          <FieldLabel htmlFor="customer-is-active">
            <Trans>Active</Trans>
          </FieldLabel>
        </FormCheckboxField>
        <div className="flex gap-4">
          <Button type="submit" disabled={saving}>
            {saving ? (
              <Trans>Creating...</Trans>
            ) : (
              <Trans>Create Customer</Trans>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/customers")}
          >
            <Trans>Cancel</Trans>
          </Button>
        </div>
      </form>
    </div>
  );
}
