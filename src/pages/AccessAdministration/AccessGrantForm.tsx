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
type DraftScope = { kind: ScopeKind; target: string };

export type AccessGrantDraft = {
  rightKind?: RightKind;
  name: string;
  scopes: DraftScope[];
  start: string;
  end: string;
};

const initialScope: DraftScope = { kind: "establishment", target: "" };
const initialDraft: AccessGrantDraft = {
  name: "",
  scopes: [initialScope],
  start: "",
  end: "",
};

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

function grantScope({
  kind,
  target,
}: DraftScope): AccessGrant["scopes"][number] {
  return kind === "tenant" || kind === "linked_employee"
    ? { kind }
    : { kind, target_id: target.toLowerCase() };
}

export function AccessGrantForm({
  administration,
  busy,
  draft = initialDraft,
  onDraftChange,
  onGrant,
  mode = "assignment",
}: {
  administration: Administration;
  busy: boolean;
  draft?: AccessGrantDraft;
  onDraftChange: (draft: AccessGrantDraft) => void;
  onGrant: (grant: AccessGrant) => void;
  mode?: "assignment" | "invitation";
}) {
  const { _ } = useLingui();
  const canAssignPermission = administration.assign_permission !== "none";
  const canAssignRole = administration.assign_role !== "none";
  const rightKind =
    canAssignRole && (draft.rightKind === "role" || !canAssignPermission)
      ? "role"
      : "permission";
  const name = draft.rightKind === rightKind ? draft.name : "";
  const [invalid, setInvalid] = useState(false);
  const tenantWide =
    administration.assign_scope === "tenant" &&
    administration[
      rightKind === "permission" ? "assign_permission" : "assign_role"
    ] === "tenant";
  const scopeKinds = (Object.keys(scopeLabels) as ScopeKind[]).filter(
    (kind) => kind !== "tenant" || tenantWide
  );
  const rows = draft.scopes.map((row) =>
    scopeKinds.includes(row.kind) ? row : initialScope
  );

  function updateDraft(change: Partial<AccessGrantDraft>) {
    onDraftChange({ ...draft, rightKind, name, ...change });
  }

  function updateScope(index: number, scope: DraftScope) {
    updateDraft({
      scopes: rows.map((row, rowIndex) => (rowIndex === index ? scope : row)),
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { start: startInput, end: endInput } = draft;
    const start = startInput
      ? timestamp(startInput)
      : new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const end = timestamp(endInput);
    const scopes = rows.map(grantScope);
    const rightName = name.trim();
    const validKind =
      rightKind === "permission" ? canAssignPermission : canAssignRole;
    if (
      !validKind ||
      !rightName ||
      !start ||
      (endInput && (!end || end <= start)) ||
      new Set(scopes.map((scope) => JSON.stringify(scope))).size !==
        scopes.length
    ) {
      setInvalid(true);
      return;
    }

    setInvalid(false);
    onGrant({
      right: { kind: rightKind, name: rightName },
      scopes,
      valid_from: start,
      valid_until: end,
    });
  }

  return (
    <form className="space-y-4 rounded-lg border p-4" onSubmit={submit}>
      <h2 className="font-semibold">
        {mode === "invitation" ? (
          <Trans>Plan an access grant</Trans>
        ) : (
          <Trans>Grant access</Trans>
        )}
      </h2>
      <fieldset disabled={busy} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">
            <Trans>Right type</Trans>
            <select
              className={plainInput}
              value={rightKind}
              onChange={(event) =>
                updateDraft({
                  rightKind:
                    event.target.value === "role" ? "role" : "permission",
                  name: "",
                  scopes: [initialScope],
                })
              }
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
              value={name}
              onChange={(event) => updateDraft({ name: event.target.value })}
            />
          </label>
        </div>
        {rows.map(({ kind, target }, index) => (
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
                  if (next) updateScope(index, { kind: next, target: "" });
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
                  value={target}
                  onChange={(event) =>
                    updateScope(index, { kind, target: event.target.value })
                  }
                />
              </label>
            )}
            {rows.length > 1 && index === rows.length - 1 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => updateDraft({ scopes: rows.slice(0, -1) })}
              >
                <Trans>Remove scope</Trans>
              </Button>
            )}
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => updateDraft({ scopes: [...rows, initialScope] })}
        >
          <Trans>Add scope</Trans>
        </Button>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">
            <Trans>Valid from (local time, optional)</Trans>
            <Input
              name="valid-from"
              type="datetime-local"
              value={draft.start}
              onChange={(event) => updateDraft({ start: event.target.value })}
            />
          </label>
          <label className="grid gap-1">
            <Trans>Valid until (local time, optional)</Trans>
            <Input
              name="valid-until"
              type="datetime-local"
              value={draft.end}
              onChange={(event) => updateDraft({ end: event.target.value })}
            />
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
          {mode === "invitation" ? (
            <Trans>Add planned grant</Trans>
          ) : (
            <Trans>Grant access</Trans>
          )}
        </Button>
      </fieldset>
    </form>
  );
}
