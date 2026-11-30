// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Textarea } from "@/ui/textarea";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import type { EstablishmentLookup } from "@/types/api/customers";

export interface CustomerEstablishmentFormValue {
  key: string;
  id?: string;
  establishment_id: string;
  contact_name: string;
  email: string;
  phone: string;
  comments: string;
}

interface Props {
  assignments: CustomerEstablishmentFormValue[];
  establishments: EstablishmentLookup[];
  disabled?: boolean;
  onChange: (key: string, value: CustomerEstablishmentFormValue) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
}

export function CustomerEstablishmentFields({
  assignments,
  establishments,
  disabled = false,
  onChange,
  onAdd,
  onRemove,
}: Props) {
  const { _ } = useLingui();
  return (
    <div className="space-y-4">
      {assignments.map((assignment, index) => {
        const number = index + 1;
        const establishmentLabel = _(msg`Establishment ${number}`);
        const localContactLabel = _(msg`Local contact name ${number}`);
        const localEmailLabel = _(msg`Local email ${number}`);
        const localPhoneLabel = _(msg`Local phone ${number}`);
        const localCommentsLabel = _(msg`Local comments ${number}`);
        const update = (
          field: keyof CustomerEstablishmentFormValue,
          value: string
        ) => onChange(assignment.key, { ...assignment, [field]: value });
        return (
          <fieldset
            key={assignment.key}
            className="space-y-4 rounded-md border border-border p-4"
          >
            <legend className="px-1 font-medium">{establishmentLabel}</legend>
            <label className="grid gap-2">
              <span>{establishmentLabel} *</span>
              <select
                aria-label={establishmentLabel}
                value={assignment.establishment_id}
                required
                disabled={disabled}
                onChange={(event) =>
                  update("establishment_id", event.target.value)
                }
                className="border-input bg-background h-10 rounded-md border px-3"
              >
                <option value="">{_(msg`Select establishment...`)}</option>
                {assignment.establishment_id &&
                  !establishments.some(
                    (item) => item.id === assignment.establishment_id
                  ) && (
                    <option value={assignment.establishment_id}>
                      {_(msg`Current establishment`)}
                    </option>
                  )}
                {establishments.map((establishment) => (
                  <option key={establishment.id} value={establishment.id}>
                    {establishment.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2">
                <span>{localContactLabel}</span>
                <Input
                  aria-label={localContactLabel}
                  disabled={disabled}
                  value={assignment.contact_name}
                  onChange={(event) =>
                    update("contact_name", event.target.value)
                  }
                />
              </label>
              <label className="grid gap-2">
                <span>{localEmailLabel}</span>
                <Input
                  aria-label={localEmailLabel}
                  type="email"
                  disabled={disabled}
                  value={assignment.email}
                  onChange={(event) => update("email", event.target.value)}
                />
              </label>
              <label className="grid gap-2">
                <span>{localPhoneLabel}</span>
                <Input
                  aria-label={localPhoneLabel}
                  type="tel"
                  disabled={disabled}
                  value={assignment.phone}
                  onChange={(event) => update("phone", event.target.value)}
                />
              </label>
              <label className="grid gap-2 sm:col-span-2">
                <span>{localCommentsLabel}</span>
                <Textarea
                  aria-label={localCommentsLabel}
                  disabled={disabled}
                  value={assignment.comments}
                  onChange={(event) => update("comments", event.target.value)}
                />
              </label>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => onRemove(assignment.key)}
            >
              {_(msg`Remove establishment ${number}`)}
            </Button>
          </fieldset>
        );
      })}
      <Button
        type="button"
        variant="outline"
        onClick={onAdd}
        disabled={disabled || establishments.length === 0}
      >
        {_(msg`Add establishment`)}
      </Button>
    </div>
  );
}
