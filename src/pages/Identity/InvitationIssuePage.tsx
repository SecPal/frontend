// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState, type FormEvent } from "react";
import { Trans } from "@lingui/react/macro";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { RouteContentFallback } from "@/components/RouteContentFallback";
import { RouteAccessDeniedState } from "@/components/RouteGuardState";
import { useAuth } from "@/hooks/useAuth";
import { useIdentitySubmission } from "@/hooks/useIdentitySubmission";
import { useInvitationContext } from "@/hooks/useUserCapabilities";
import { isIdentityOperationId } from "@/lib/identityLink";
import { issueInvitation } from "@/services/identityOperationsApi";
import type { AccessGrant, MembershipUiAuthorization } from "@/types/api";
import { Button, Field, FieldLabel, Input } from "@/ui";
import { AccessGrantForm } from "../AccessAdministration/AccessGrantForm";
import type { AccessGrantDraft } from "../AccessAdministration/AccessGrantForm";
import { OperationFeedback } from "./OperationFeedback";

function InvitationForm({
  administration,
  tenantName,
}: {
  administration: MembershipUiAuthorization["administration"];
  tenantName: string;
}) {
  const { _ } = useLingui();
  const [grants, setGrants] = useState<AccessGrant[]>([]);
  const [draft, setDraft] = useState<AccessGrantDraft>();
  const [invalid, setInvalid] = useState(false);
  const { result, pending, submit, clearFeedback } = useIdentitySubmission();
  const canPlanGrant =
    administration.assign_scope !== "none" &&
    (administration.assign_permission !== "none" ||
      administration.assign_role !== "none");

  function addGrant(grant: AccessGrant) {
    if (
      grants.some(
        (existing) => JSON.stringify(existing) === JSON.stringify(grant)
      )
    )
      return;
    setGrants([...grants, grant]);
    setDraft(undefined);
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const employeeId = String(form.get("employee_id") ?? "")
      .trim()
      .toLowerCase();
    const canKeepGrant = (grant: AccessGrant) => {
      const authority =
        grant.right.kind === "role"
          ? administration.assign_role
          : administration.assign_permission;
      return (
        administration.assign_scope !== "none" &&
        authority !== "none" &&
        grant.scopes.every(
          ({ kind }) =>
            kind !== "tenant" ||
            (administration.assign_scope === "tenant" && authority === "tenant")
        )
      );
    };
    const validBasis = employeeId
      ? isIdentityOperationId(employeeId)
      : grants.length > 0 &&
        !grants.some((grant) =>
          grant.scopes.some(({ kind }) => kind === "linked_employee")
        );
    if (!validBasis || !grants.every(canKeepGrant)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    const request = employeeId
      ? { email, employee_id: employeeId, grants }
      : { email, grants };
    void submit(
      (signal) => issueInvitation(request, signal),
      () => {
        setGrants([]);
        setDraft(undefined);
      }
    );
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">
          <Trans>Invite someone</Trans>
        </h1>
        <p className="text-muted-foreground">{tenantName}</p>
      </div>
      {result === "accepted" ? (
        <>
          <p role="status">
            <Trans>The invitation request was accepted.</Trans>
          </p>
          <Button variant="outline" onClick={clearFeedback}>
            <Trans>Prepare another invitation</Trans>
          </Button>
        </>
      ) : (
        <>
          <form className="space-y-4" onSubmit={send} id="invite-member">
            <fieldset disabled={pending} className="space-y-4">
              <Field>
                <FieldLabel htmlFor="invite-email">
                  <Trans>Email address</Trans>
                </FieldLabel>
                <Input
                  name="email"
                  id="invite-email"
                  type="email"
                  maxLength={254}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="invite-employee">
                  <Trans>Employee identifier (optional)</Trans>
                </FieldLabel>
                <Input
                  name="employee_id"
                  id="invite-employee"
                  maxLength={36}
                  autoComplete="off"
                />
              </Field>
              <p className="text-muted-foreground text-sm">
                <Trans>
                  Link an authorized Employee record or add at least one planned
                  access grant.
                </Trans>
              </p>
            </fieldset>
          </form>
          {(canPlanGrant || grants.length > 0) && (
            <>
              {grants.length > 0 && (
                <ul
                  className="space-y-2"
                  aria-label={_(msg`Planned access grants`)}
                >
                  {grants.map((grant, index) => (
                    <li
                      key={JSON.stringify(grant)}
                      className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                    >
                      <span>{grant.right.name}</span>
                      <Button
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          setGrants(
                            grants.filter((_, position) => position !== index)
                          )
                        }
                      >
                        <Trans>Remove planned grant</Trans>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {canPlanGrant && (
                <AccessGrantForm
                  administration={administration}
                  busy={pending}
                  draft={draft}
                  onDraftChange={setDraft}
                  onGrant={addGrant}
                  mode="invitation"
                />
              )}
            </>
          )}
          {invalid && (
            <p role="alert">
              <Trans>
                Check the Employee identifier and planned grants against your
                current access.
              </Trans>
            </p>
          )}
          <OperationFeedback result={result} />
          <Button type="submit" form="invite-member" disabled={pending}>
            <Trans>Send invitation</Trans>
          </Button>
        </>
      )}
    </div>
  );
}

export default function InvitationIssuePage() {
  const { uiAuthorization } = useAuth();
  const context = useInvitationContext();
  if (uiAuthorization?.status === "loading") return <RouteContentFallback />;
  if (!context) return <RouteAccessDeniedState />;
  return (
    <InvitationForm
      key={context.generation ?? context.membership.membership_id}
      administration={context.administration}
      tenantName={context.membership.tenant_name}
    />
  );
}
