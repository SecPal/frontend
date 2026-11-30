// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import type {
  AccessAssignmentListEntry,
  AccessRecipient,
  AccessRecipientPage,
  MembershipUiAuthorization,
} from "@/types/api";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { RouteAccessDeniedState } from "../../components/RouteGuardState";
import {
  useAccessAdministrationContext,
  useAccessRecipientPage,
} from "../../hooks/useAccessRecipientPage";
import { authLifecycle } from "../../lib/authLifecycle";
import { formatApiDateTime } from "../../lib/dateUtils";
import { AuthApiError } from "../../services/AuthApiError";
import {
  createAccessAssignment,
  listAccessAssignments,
  listAccessRecipients,
  revokeAccessAssignment,
} from "../../services/accessAssignmentsApi";
import { isOnline } from "../../services/sessionEvents";
import { AccessGrantForm, type AccessGrantDraft } from "./AccessGrantForm";

const recipientStatus = {
  active: msg`Active`,
  planned: msg`Planned`,
  suspended: msg`Suspended`,
};
const scopeStatus = {
  tenant: msg`Entire workspace`,
  establishment: msg`Establishment`,
  customer: msg`Customer`,
  site: msg`Site`,
  linked_employee: msg`Linked employee`,
  recipient_membership: msg`Recipient membership`,
};
type Administration = MembershipUiAuthorization["administration"];
type Failure = "denied" | "conflict" | "invalid" | "request";
const failures = {
  denied: msg`This access operation is unavailable.`,
  conflict: msg`Access changed while you were working. Review the current selection and try again.`,
  invalid: msg`The requested right, targets or validity interval are invalid.`,
  request: msg`SecPal could not update access. Try again.`,
} satisfies Record<Failure, ReturnType<typeof msg>>;

function mutationFailure(error: unknown): Failure {
  if (!(error instanceof AuthApiError)) return "request";
  switch (error.status) {
    case 401:
    case 403:
      return "denied";
    case 404:
    case 409:
      return "conflict";
    case 422:
      return "invalid";
    default:
      return "request";
  }
}

function RecipientAssignments({
  activeId,
  recipient,
  administration,
  draft,
  onDraftChange,
  onSelectionUnavailable,
}: {
  activeId: string;
  recipient: AccessRecipient;
  administration: Administration;
  draft?: AccessGrantDraft;
  onDraftChange: (draft: AccessGrantDraft) => void;
  onSelectionUnavailable: () => void;
}) {
  const { _, i18n } = useLingui();
  const [revision, setRevision] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{
    revision: number;
    data: AccessAssignmentListEntry[] | null;
  }>();
  const mutation = useRef<AbortController | undefined>(undefined);
  const canRead = administration.read !== "none";
  const canGrant =
    administration.assign_scope !== "none" &&
    (administration.assign_permission !== "none" ||
      administration.assign_role !== "none");
  const id = recipient.membership_id;

  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    const isCurrent = authLifecycle.observeAuthenticatedGeneration();
    const publish = (data: AccessAssignmentListEntry[] | null) => {
      if (!controller.signal.aborted && isCurrent() && isOnline()) {
        setLoaded({ revision, data });
      }
    };
    let waiting = false;
    function read() {
      if (waiting || !isCurrent() || !isOnline()) return;
      waiting = true;
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(5_000),
      ]);
      void listAccessAssignments(id, signal)
        .then(publish, () => publish(null))
        .finally(() => {
          waiting = false;
        });
    }
    read();
    const timer = setInterval(read, 10_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [canRead, id, revision]);

  async function mutate(action: (signal: AbortSignal) => Promise<unknown>) {
    if (mutation.current || !isOnline()) return;
    const controller = new AbortController();
    const ownsGeneration = authLifecycle.observeAuthenticatedGeneration();
    const current = () =>
      !controller.signal.aborted && ownsGeneration() && isOnline();
    mutation.current = controller;
    setBusy(true);
    setConfirm(null);
    setFailure(null);
    setChanged(false);
    try {
      const page = await listAccessRecipients(
        activeId,
        { search: id },
        controller.signal
      );
      if (!current()) return;
      if (
        !page.data.some(
          (entry) =>
            entry.membership_id === id && entry.status === recipient.status
        )
      ) {
        onSelectionUnavailable();
        return;
      }
      await action(controller.signal);
      if (current()) {
        setRevision((previous) => previous + 1);
        setChanged(true);
      }
    } catch (error) {
      if (current()) {
        setFailure(mutationFailure(error));
        setRevision((previous) => previous + 1);
      }
    } finally {
      if (mutation.current === controller) mutation.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const data =
    canRead && loaded?.revision === revision ? loaded.data : undefined;
  return (
    <section className="min-w-0 space-y-4">
      <header>
        <h2 className="text-lg font-semibold">
          {recipient.display_name ?? id}
        </h2>
        <p className="text-muted-foreground">
          {_(recipientStatus[recipient.status])}
        </p>
      </header>
      {failure && <p role="alert">{_(failures[failure])}</p>}
      {changed && (
        <p role="status">
          <Trans>Access updated.</Trans>
        </p>
      )}
      {canGrant && (
        <AccessGrantForm
          administration={administration}
          busy={busy}
          draft={draft}
          onDraftChange={onDraftChange}
          onGrant={(grant) =>
            void mutate((signal) => createAccessAssignment(id, grant, signal))
          }
        />
      )}
      {canRead && (
        <section className="space-y-3">
          <h2 className="font-semibold">
            <Trans>Access assignments</Trans>
          </h2>
          {data === undefined && (
            <p role="status">
              <Trans>Loading assignments…</Trans>
            </p>
          )}
          {data === null && (
            <p role="alert">
              <Trans>Assignments are unavailable.</Trans>
            </p>
          )}
          {data?.length === 0 && (
            <p>
              <Trans>No visible assignments.</Trans>
            </p>
          )}
          {data && data.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {data.map((assignment) => {
                const { grant, revoked_at: revoked } = assignment;
                return (
                  <li className="space-y-2 p-4" key={assignment.id}>
                    <p className="font-medium">{grant.right.name}</p>
                    <ul className="text-muted-foreground space-y-1 break-words text-sm">
                      {grant.scopes.map((scope) => (
                        <li key={JSON.stringify(scope)}>
                          {_(scopeStatus[scope.kind])}
                          {"target_id" in scope ? ` · ${scope.target_id}` : ""}
                        </li>
                      ))}
                    </ul>
                    <p className="text-sm">
                      {formatApiDateTime(grant.valid_from, {
                        locale: i18n.locale,
                      })}
                      {grant.valid_until &&
                        ` – ${formatApiDateTime(grant.valid_until, { locale: i18n.locale })}`}
                    </p>
                    {revoked && (
                      <p className="text-sm">
                        <Trans>Revoked</Trans>
                      </p>
                    )}
                    {assignment.revocable &&
                      administration.revoke !== "none" &&
                      (confirm === assignment.id ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="destructive"
                            disabled={busy}
                            onClick={() =>
                              void mutate((signal) =>
                                revokeAccessAssignment(
                                  id,
                                  assignment.id,
                                  signal
                                )
                              )
                            }
                          >
                            <Trans>Confirm revocation</Trans>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setConfirm(null)}
                          >
                            <Trans>Cancel</Trans>
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() => setConfirm(assignment.id)}
                        >
                          <Trans>Revoke access</Trans>
                        </Button>
                      ))}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}

export default function AccessAdministrationPage() {
  const { _ } = useLingui();
  const context = useAccessAdministrationContext();
  const [search, setSearch] = useState("");
  const [after, setAfter] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [stale, setStale] = useState(false);
  const [draft, setDraft] = useState<AccessGrantDraft>();
  const activeId = context?.id ?? null;
  const onDiscovery = useCallback((page: AccessRecipientPage | null) => {
    if (!page) setDraft(undefined);
  }, []);
  const onExactSelection = useCallback(
    (page: AccessRecipientPage | null) => {
      if (!page?.data.some((entry) => entry.membership_id === selected)) {
        setDraft(undefined);
      }
    },
    [selected]
  );
  const visible = useAccessRecipientPage(
    activeId,
    context?.generation,
    search,
    after,
    onDiscovery
  );
  const exact = useAccessRecipientPage(
    selected ? activeId : null,
    context?.generation,
    selected ?? "",
    undefined,
    onExactSelection
  );
  const recipient = exact.page?.data.find(
    (entry) => entry.membership_id === selected
  );

  function performSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSearch(String(data.get("search") ?? "").trim());
    setAfter(undefined);
    setSelected(undefined);
    setDraft(undefined);
    setStale(false);
  }

  if (!context || visible.status === "unavailable")
    return <RouteAccessDeniedState />;
  if (visible.status === "loading" || visible.status === "revalidating")
    return (
      <p role="status">
        <Trans>Checking recipient access…</Trans>
      </p>
    );

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">
        <Trans>Access administration</Trans>
      </h1>
      <div className="grid gap-6 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
        <section className="space-y-3">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={performSearch}
          >
            <label className="grid flex-1 gap-1">
              <Trans>Find a recipient</Trans>
              <Input
                name="search"
                defaultValue={search}
                maxLength={100}
                autoComplete="off"
              />
            </label>
            <Button type="submit">
              <Trans>Search</Trans>
            </Button>
          </form>
          {visible.page.data.length === 0 && (
            <p>
              <Trans>No recipients are available.</Trans>
            </p>
          )}
          {visible.page.data.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {visible.page.data.map((entry) => (
                <li key={entry.membership_id}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-start hover:bg-muted focus-visible:outline-2 aria-pressed:bg-muted"
                    aria-pressed={selected === entry.membership_id}
                    onClick={() => {
                      if (selected !== entry.membership_id) setDraft(undefined);
                      setSelected(entry.membership_id);
                      setStale(false);
                    }}
                  >
                    <span className="block break-words">
                      {entry.display_name ?? entry.membership_id}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {_(recipientStatus[entry.status])} ·{" "}
                      {entry.membership_id.slice(-8)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            {after && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setAfter(undefined)}
              >
                <Trans>First page</Trans>
              </Button>
            )}
            {visible.page.next_cursor && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setAfter(visible.page.next_cursor ?? undefined)}
              >
                <Trans>Next page</Trans>
              </Button>
            )}
          </div>
        </section>
        {selected &&
          (exact.status === "loading" || exact.status === "revalidating") && (
            <p role="status">
              <Trans>Checking the selected recipient…</Trans>
            </p>
          )}
        {(stale ||
          (selected &&
            (exact.status === "ready" || exact.status === "unavailable") &&
            !recipient)) && (
          <p role="alert">
            <Trans>This recipient is no longer available.</Trans>
          </p>
        )}
        {recipient && (
          <RecipientAssignments
            key={recipient.membership_id}
            activeId={context.id}
            recipient={recipient}
            administration={context.administration}
            draft={draft}
            onDraftChange={setDraft}
            onSelectionUnavailable={() => {
              setSelected(undefined);
              setDraft(undefined);
              setStale(true);
            }}
          />
        )}
      </div>
    </div>
  );
}
