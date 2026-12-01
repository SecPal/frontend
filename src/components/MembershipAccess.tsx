// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Trans } from "@lingui/react/macro";
import { useAuth } from "../hooks/useAuth";
import { AuthApiError } from "../services/AuthApiError";
import { buttonVariants } from "../ui/styles";

export function MembershipSelector() {
  const {
    membershipContext,
    isMembershipChanging,
    selectMembership,
    setMembershipPreference,
  } = useAuth();
  const [failure, setFailure] = useState<"unavailable" | "request" | null>(
    null
  );
  const [isSavingPreference, setIsSavingPreference] = useState(false);

  if (membershipContext === undefined) {
    return null;
  }

  const memberships = membershipContext?.memberships ?? [];
  const active = memberships.filter(({ status }) => status === "active");
  const selected = active.find((membership) => membership.selected);

  async function handleSelection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const membershipId = new FormData(event.currentTarget).get("membership");
    if (
      typeof membershipId !== "string" ||
      !membershipId ||
      !selectMembership
    ) {
      return;
    }
    setFailure(null);
    try {
      await selectMembership(membershipId);
    } catch (error) {
      setFailure(
        error instanceof AuthApiError && error.code === "MEMBERSHIP_UNAVAILABLE"
          ? "unavailable"
          : "request"
      );
    }
  }

  async function handlePreference(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const preference = new FormData(event.currentTarget).get("preference");
    if (
      (preference !== "ask" && preference !== "resume_last") ||
      !setMembershipPreference
    ) {
      return;
    }
    setFailure(null);
    setIsSavingPreference(true);
    try {
      await setMembershipPreference(preference);
    } catch {
      setFailure("request");
    } finally {
      setIsSavingPreference(false);
    }
  }

  return (
    <section className="mb-8 max-w-xl space-y-4">
      <h2 className="text-lg font-semibold">
        <Trans>Workspace</Trans>
      </h2>
      {isMembershipChanging ? (
        <p role="status">
          <Trans>Checking your workspace access…</Trans>
        </p>
      ) : membershipContext === null ? (
        <p>
          <Trans>Reconnect or reload to check your workspace access.</Trans>
        </p>
      ) : active.length === 0 ? (
        <p>
          <Trans>Your account has no active workspace.</Trans>
        </p>
      ) : (
        <>
          {selected && <p>{selected.tenant_name}</p>}
          {active.length > 1 && (
            <>
              <form
                onSubmit={handleSelection}
                className="flex flex-wrap items-end gap-3"
              >
                <label className="grid gap-1">
                  <Trans>Choose a workspace</Trans>
                  <select
                    key={selected?.membership_id}
                    name="membership"
                    required
                    defaultValue={selected?.membership_id ?? ""}
                    className="rounded-md border bg-background p-2"
                  >
                    {!selected && <option value="" />}
                    {active.map((membership) => (
                      <option
                        key={membership.membership_id}
                        value={membership.membership_id}
                      >
                        {membership.tenant_name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className={buttonVariants()}>
                  <Trans>Open workspace</Trans>
                </button>
              </form>
              {setMembershipPreference && (
                <form
                  onSubmit={handlePreference}
                  className="flex flex-wrap items-end gap-3"
                >
                  <label className="grid gap-1">
                    <Trans>Workspace at sign-in</Trans>
                    <select
                      key={membershipContext.preference}
                      name="preference"
                      defaultValue={membershipContext.preference}
                      className="rounded-md border bg-background p-2"
                    >
                      <option value="ask">
                        <Trans>Ask me each time</Trans>
                      </option>
                      <option value="resume_last">
                        <Trans>Resume my last workspace</Trans>
                      </option>
                    </select>
                  </label>
                  <button
                    type="submit"
                    disabled={isSavingPreference}
                    className={buttonVariants({ variant: "outline" })}
                  >
                    <Trans>Save</Trans>
                  </button>
                </form>
              )}
            </>
          )}
          {selected?.employee_id && (
            <Link
              to="/onboarding"
              className={buttonVariants({ variant: "outline" })}
            >
              <Trans>Open onboarding</Trans>
            </Link>
          )}
        </>
      )}
      {failure && (
        <p role="alert">
          {failure === "unavailable" ? (
            <Trans>
              This workspace is unavailable. Choose an available workspace.
            </Trans>
          ) : (
            <Trans>SecPal could not update your workspace. Try again.</Trans>
          )}
        </p>
      )}
    </section>
  );
}

export function MembershipAccess({ children }: { children: React.ReactNode }) {
  const { membershipContext, membershipGeneration } = useAuth();
  if (membershipContext === undefined) {
    return children;
  }

  const selected = membershipContext?.memberships.find(
    (membership) => membership.selected && membership.status === "active"
  );
  if (!selected) {
    return <MembershipSelector />;
  }

  return (
    <Fragment key={membershipGeneration ?? selected.membership_id}>
      {children}
    </Fragment>
  );
}
