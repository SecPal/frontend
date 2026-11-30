// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState, type FormEvent } from "react";
import { useLingui } from "@lingui/react";
import { msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { AccessGrant, MembershipUiAuthorization } from "@/types/api";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";

type ScopeKind = AccessGrant["scopes"][number]["kind"];
type RightKind = AccessGrant["right"]["kind"];
type Administration = MembershipUiAuthorization["administration"];

const scopeLabels = {
  tenant: msg`Entire workspace`,
  establishment: msg`Establishment`,
  customer: msg`Customer`,
  site: msg`Site`,
  linked_employee: msg`Linked employee`,
  recipient_membership: msg`Recipient membership`,
} satisfies Record<ScopeKind, ReturnType<typeof msg>>;
const uuid =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const plainInput = "min-h-9 rounded-md border border-input bg-background px-3";

function timestamp(value: string): string | null {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? date.toISOString().replace(".000Z", "Z")
    : null;
}

function scopeFromForm(
  kind: ScopeKind,
  data: FormData,
  row: number
): AccessGrant["scopes"][number] {
  return kind === "tenant" || kind === "linked_employee"
    ? { kind }
    : {
        kind,
        target_id: String(data.get(`target-${row}`) ?? "").toLowerCase(),
      };
}

export function AccessGrantForm({
  administration,
  busy,
  onGrant,
}: {
  administration: Administration;
  busy: boolean;
  onGrant: (grant: AccessGrant) => void;
}) {
  const { _ } = useLingui();
  const canAssignPermission = administration.assign_permission !== "none";
  const canAssignRole = administration.assign_role !== "none";
  const [rightKind, setRightKind] = useState<RightKind>(
    canAssignPermission ? "permission" : "role"
  );
  const [rows, setRows] = useState<ScopeKind[]>(["establishment"]);
  const [invalid, setInvalid] = useState(false);
  const tenantWide =
    administration.assign_scope === "tenant" &&
    administration[
      rightKind === "permission" ? "assign_permission" : "assign_role"
    ] === "tenant";
  const scopeKinds = (Object.keys(scopeLabels) as ScopeKind[]).filter(
    (kind) => kind !== "tenant" || tenantWide
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const startInput = String(data.get("valid-from") ?? "");
    const endInput = String(data.get("valid-until") ?? "");
    const start = startInput
      ? timestamp(startInput)
      : new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const end = timestamp(endInput);
    const scopes = rows.map((kind, index) => scopeFromForm(kind, data, index));
    const name = String(data.get("right-name") ?? "").trim();
    const validKind =
      rightKind === "permission" ? canAssignPermission : canAssignRole;
    if (
      !validKind ||
      !name ||
      !start ||
      (endInput && (!end || end <= start)) ||
      rows.some((kind) => !scopeKinds.includes(kind)) ||
      new Set(scopes.map((scope) => JSON.stringify(scope))).size !==
        scopes.length
    ) {
      setInvalid(true);
      return;
    }

    setInvalid(false);
    onGrant({
      right: { kind: rightKind, name },
      scopes,
      valid_from: start,
      valid_until: end,
    });
  }

  return (
    <form className="space-y-4 rounded-lg border p-4" onSubmit={submit}>
      <h2 className="font-semibold">
        <Trans>Grant access</Trans>
      </h2>
      <fieldset disabled={busy} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">
            <Trans>Right type</Trans>
            <select
              className={plainInput}
              value={rightKind}
              onChange={(event) => {
                setRightKind(
                  event.target.value === "role" ? "role" : "permission"
                );
                setRows(["establishment"]);
              }}
            >
              {canAssignPermission && (
                <option value="permission">{_(msg`Permission`)}</option>
              )}
              {canAssignRole && <option value="role">{_(msg`Role`)}</option>}
            </select>
          </label>
          <label className="grid gap-1">
            <Trans>Permission or role name</Trans>
            <Input
              name="right-name"
              required
              maxLength={255}
              autoComplete="off"
            />
          </label>
        </div>
        {rows.map((kind, index) => (
          <div className="flex flex-wrap items-end gap-2" key={index}>
            <label className="grid gap-1">
              <Trans>Scope type</Trans>
              <select
                className={plainInput}
                value={kind}
                onChange={(event) => {
                  const next = scopeKinds.find(
                    (item) => item === event.target.value
                  );
                  if (next)
                    setRows(
                      rows.map((row, rowIndex) =>
                        index === rowIndex ? next : row
                      )
                    );
                }}
              >
                {scopeKinds.map((option) => (
                  <option key={option} value={option}>
                    {_(scopeLabels[option])}
                  </option>
                ))}
              </select>
            </label>
            {kind !== "tenant" && kind !== "linked_employee" && (
              <label className="grid min-w-52 flex-1 gap-1">
                <Trans>Scope identifier</Trans>
                <Input
                  key={kind}
                  name={`target-${index}`}
                  required
                  pattern={uuid}
                  autoComplete="off"
                />
              </label>
            )}
            {rows.length > 1 && index === rows.length - 1 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setRows(rows.slice(0, -1))}
              >
                <Trans>Remove scope</Trans>
              </Button>
            )}
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => setRows([...rows, "establishment"])}
        >
          <Trans>Add scope</Trans>
        </Button>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">
            <Trans>Valid from (local time, optional)</Trans>
            <Input name="valid-from" type="datetime-local" />
          </label>
          <label className="grid gap-1">
            <Trans>Valid until (local time, optional)</Trans>
            <Input name="valid-until" type="datetime-local" />
          </label>
        </div>
        {invalid && (
          <p role="alert">
            <Trans>
              Check the right, scope identifiers and validity interval.
            </Trans>
          </p>
        )}
        <Button type="submit">
          <Trans>Grant access</Trans>
        </Button>
      </fieldset>
    </form>
  );
}
