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
import { formatBusinessAddress } from "@/lib/businessAddress";
import { formatDateTime } from "@/lib/dateUtils";
import { AuthApiError } from "@/services/AuthApiError";
import { listEstablishments } from "@/services/establishmentApi";
import {
  createEmploymentPeriod,
  createEstablishmentAssignment,
  getApplicableEmploymentTerms,
  getEffectiveEstablishmentAssignment,
  listEmploymentPeriods,
  listPersonnelEvidence,
} from "@/services/employmentApi";
import type { components } from "@/types/api/flatResources.generated";
import { Badge, Button, Field, FieldLabel, Input } from "@/ui";
import { useResourceRead } from "@/hooks/useResourceRead";

type Schema = components["schemas"];
type Period = Schema["EmploymentPeriod"];
type Mode = "period" | "transfer";

const contractTypes = {
  full_time: msg`Full Time`,
  part_time: msg`Part Time`,
  minijob: msg`Minijob`,
  freelance: msg`Freelance`,
} satisfies Record<Schema["EmploymentContractType"], ReturnType<typeof msg>>;

const periodStatus = {
  current: msg`Current period`,
  future: msg`Future period`,
  past: msg`Past period`,
};

function toTimestamp(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/u, "Z");
}

function utcDateTime(date: Date): string {
  return date.toISOString().slice(0, 19);
}

function readUtcInstant(value: string): string | null {
  const withSeconds = value.length === 16 ? value + ":00" : value;
  const date = new Date(withSeconds + "Z");
  return Number.isFinite(date.getTime()) && utcDateTime(date) === withSeconds
    ? toTimestamp(date)
    : null;
}

function classifyPeriod(period: Period, at: string): keyof typeof periodStatus {
  if (period.valid_from > at) return "future";
  return period.valid_until !== null && period.valid_until <= at
    ? "past"
    : "current";
}

function EmploymentSnapshot({
  employeeId,
  periodId,
  instant,
}: {
  employeeId: string;
  periodId?: string;
  instant: string;
}) {
  const { _, i18n } = useLingui();
  const readAssignment = useCallback(
    (signal: AbortSignal) =>
      getEffectiveEstablishmentAssignment(employeeId, instant, signal),
    [employeeId, instant]
  );
  const readTerms = useCallback(
    (signal: AbortSignal) =>
      periodId
        ? getApplicableEmploymentTerms(employeeId, periodId, instant, signal)
        : Promise.resolve(null),
    [employeeId, instant, periodId]
  );
  const assignment = useResourceRead(readAssignment);
  const terms = useResourceRead(readTerms);

  return (
    <dl className="space-y-3">
      <div>
        <dt className="font-medium">
          <Trans>Establishment at this time</Trans>
        </dt>
        <dd>
          {assignment.status === "loading" && (
            <span role="status">
              <Trans>Loading establishment assignment…</Trans>
            </span>
          )}
          {assignment.status === "unavailable" && (
            <Trans>Establishment assignment is unavailable.</Trans>
          )}
          {assignment.status === "ready" && (
            <>
              <p>{assignment.value.establishment.name}</p>
              <p className="text-sm text-muted-foreground">
                {formatBusinessAddress(assignment.value.establishment.address)}
              </p>
            </>
          )}
        </dd>
      </div>
      {periodId && (
        <div>
          <dt className="font-medium">
            <Trans>Applicable contract terms</Trans>
          </dt>
          <dd>
            {terms.status === "loading" && (
              <span role="status">
                <Trans>Loading employment terms…</Trans>
              </span>
            )}
            {terms.status === "unavailable" && (
              <Trans>Employment terms are unavailable.</Trans>
            )}
            {terms.status === "ready" && terms.value && (
              <div className="space-y-1">
                <p>{_(contractTypes[terms.value.contract_type])}</p>
                {terms.value.position && <p>{terms.value.position}</p>}
                {terms.value.weekly_hours != null && (
                  <p>
                    <Trans>Weekly hours</Trans> {terms.value.weekly_hours}
                  </p>
                )}
                {terms.value.monthly_hours != null && (
                  <p>
                    <Trans>Monthly hours</Trans> {terms.value.monthly_hours}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  <Trans>
                    Effective from{" "}
                    {formatDateTime(terms.value.effective_from, i18n.locale)}
                  </Trans>
                </p>
              </div>
            )}
          </dd>
        </div>
      )}
    </dl>
  );
}

interface EmploymentChangeProps {
  employeeId: string;
  mode: Mode;
  onCancel: () => void;
  onSaved: (instant: string) => void;
}

function EmploymentChange({
  employeeId,
  mode,
  onCancel,
  onSaved,
}: EmploymentChangeProps) {
  const { _ } = useLingui();
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<
    "interval" | "conflict" | "validation" | "unavailable" | null
  >(null);
  const readOptions = useCallback(
    async (signal: AbortSignal) => {
      const [establishments, evidence] = await Promise.all([
        listEstablishments(signal),
        mode === "period"
          ? listPersonnelEvidence(employeeId, signal)
          : Promise.resolve([]),
      ]);
      return {
        establishments: establishments.filter(
          (item) => item.closed_at === null
        ),
        evidence: evidence.filter(
          (item) => item.classification === "agreement"
        ),
      };
    },
    [employeeId, mode]
  );
  const options = useResourceRead(readOptions);

  useEffect(() => () => active.current?.abort(), []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || options.status !== "ready") return;

    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "");
    const validFrom = readUtcInstant(field("valid_from"));
    const end = field("valid_until");
    const validUntil = end ? readUtcInstant(end) : null;
    const establishmentId = field("establishment_id");
    if (!validFrom || (end && (!validUntil || validUntil <= validFrom))) {
      setError("interval");
      return;
    }
    if (
      !options.value.establishments.some((item) => item.id === establishmentId)
    ) {
      setError("validation");
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setError(null);
    setPending(true);

    try {
      if (mode === "period") {
        const evidenceId = field("evidence_id");
        const contractType = field("contract_type");
        if (
          !options.value.evidence.some((item) => item.id === evidenceId) ||
          !Object.prototype.hasOwnProperty.call(contractTypes, contractType)
        ) {
          setError("validation");
          return;
        }
        await createEmploymentPeriod(
          employeeId,
          {
            valid_from: validFrom,
            valid_until: validUntil,
            establishment_id: establishmentId,
            initial_terms: {
              evidence_id: evidenceId,
              contract_type: contractType as Schema["EmploymentContractType"],
              position: field("position").trim() || null,
            },
          },
          signal
        );
      } else {
        const previous = await getEffectiveEstablishmentAssignment(
          employeeId,
          validFrom,
          signal
        );
        if (signal.aborted) return;
        await createEstablishmentAssignment(
          employeeId,
          {
            establishment_id: establishmentId,
            replaces_assignment_id: previous.id,
            valid_from: validFrom,
            valid_until: previous.valid_until,
          },
          signal
        );
      }
      if (!signal.aborted) onSaved(validFrom);
    } catch (failure) {
      if (!signal.aborted) {
        const status =
          failure instanceof AuthApiError ? failure.status : undefined;
        setError(
          status === 409
            ? "conflict"
            : status === 422
              ? "validation"
              : "unavailable"
        );
      }
    } finally {
      if (active.current === controller) active.current = null;
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-lg border p-4">
      <h3 className="font-semibold">
        {mode === "period" ? (
          <Trans>Add employment period</Trans>
        ) : (
          <Trans>Schedule establishment transfer</Trans>
        )}
      </h3>
      {options.status === "loading" && (
        <p role="status">
          <Trans>Loading available options…</Trans>
        </p>
      )}
      {options.status === "unavailable" && (
        <p role="alert">
          <Trans>Options are unavailable for this change.</Trans>
        </p>
      )}
      {options.status === "ready" &&
        options.value.establishments.length === 0 && (
          <p>
            <Trans>No active establishments are visible.</Trans>
          </p>
        )}
      {options.status === "ready" &&
        mode === "period" &&
        options.value.evidence.length === 0 && (
          <p>
            <Trans>
              Authorized agreement evidence is required to add an employment
              period.
            </Trans>
          </p>
        )}
      {options.status === "ready" &&
        options.value.establishments.length > 0 &&
        (mode === "transfer" || options.value.evidence.length > 0) && (
          <form className="space-y-4" onSubmit={(event) => void save(event)}>
            <div className="grid gap-3 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="employment-valid-from">
                  <Trans>Effective from (UTC)</Trans>
                </FieldLabel>
                <Input
                  type="datetime-local"
                  step={1}
                  id="employment-valid-from"
                  name="valid_from"
                  required
                  disabled={pending}
                />
              </Field>
              {mode === "period" && (
                <Field>
                  <FieldLabel htmlFor="employment-valid-until">
                    <Trans>Agreed expiry (UTC)</Trans>
                  </FieldLabel>
                  <Input
                    type="datetime-local"
                    step={1}
                    id="employment-valid-until"
                    name="valid_until"
                    disabled={pending}
                  />
                </Field>
              )}
            </div>
            <Field>
              <FieldLabel htmlFor="employment-establishment">
                <Trans>Establishment</Trans>
              </FieldLabel>
              <select
                className="rounded-md border bg-background p-2"
                id="employment-establishment"
                name="establishment_id"
                defaultValue=""
                required
                disabled={pending}
              >
                <option value="">{_(msg`Select establishment`)}</option>
                {options.value.establishments.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            {mode === "period" && (
              <>
                <Field>
                  <FieldLabel htmlFor="employment-evidence">
                    <Trans>Agreement evidence</Trans>
                  </FieldLabel>
                  <select
                    className="rounded-md border bg-background p-2"
                    id="employment-evidence"
                    name="evidence_id"
                    defaultValue=""
                    required
                    disabled={pending}
                  >
                    <option value="">{_(msg`Select evidence`)}</option>
                    {options.value.evidence.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title ??
                          item.file_name ??
                          _(msg`Agreement without a title`)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="employment-contract-type">
                    <Trans>Contract Type</Trans>
                  </FieldLabel>
                  <select
                    className="rounded-md border bg-background p-2"
                    id="employment-contract-type"
                    name="contract_type"
                    defaultValue=""
                    required
                    disabled={pending}
                  >
                    <option value="">{_(msg`Select contract type`)}</option>
                    {Object.entries(contractTypes).map(([type, label]) => (
                      <option key={type} value={type}>
                        {_(label)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="employment-position">
                    <Trans>Position</Trans>
                  </FieldLabel>
                  <Input
                    id="employment-position"
                    name="position"
                    disabled={pending}
                    maxLength={255}
                  />
                </Field>
              </>
            )}
            {error && (
              <p role="alert" className="text-destructive">
                {
                  {
                    interval: (
                      <Trans>
                        Enter valid UTC times and an end after the start.
                      </Trans>
                    ),
                    conflict: (
                      <Trans>
                        The requested interval conflicts with existing
                        employment history. Review the history and try again.
                      </Trans>
                    ),
                    validation: (
                      <Trans>Review the entered employment details.</Trans>
                    ),
                    unavailable: (
                      <Trans>This employment change is unavailable.</Trans>
                    ),
                  }[error]
                }
              </p>
            )}
            <Button type="submit" disabled={pending}>
              <Trans>Save employment change</Trans>
            </Button>
          </form>
        )}
      <Button
        type="button"
        variant="outline"
        onClick={onCancel}
        disabled={pending}
      >
        <Trans>Cancel</Trans>
      </Button>
    </section>
  );
}

export function EmploymentPanel({
  employeeId,
  canManage,
}: {
  employeeId: string;
  canManage: boolean;
}) {
  const { _, i18n } = useLingui();
  const [instant, setInstant] = useState(() => toTimestamp(new Date()));
  const [inspectionError, setInspectionError] = useState(false);
  const [mode, setMode] = useState<Mode | null>(null);
  const [revision, setRevision] = useState(0);
  const readPeriods = useCallback(
    (signal: AbortSignal) => listEmploymentPeriods(employeeId, signal),
    [employeeId]
  );
  const periods = useResourceRead(readPeriods, revision);
  const now = toTimestamp(new Date());
  const periodAtInstant =
    periods.status === "ready"
      ? periods.value.find(
          (period) => classifyPeriod(period, instant) === "current"
        )
      : undefined;

  function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const at = readUtcInstant(
      String(new FormData(event.currentTarget).get("effective_at") ?? "")
    );
    if (at) setInstant(at);
    setInspectionError(at === null);
  }

  return (
    <div className="space-y-5">
      <h2 className="text-lg font-semibold">
        <Trans>Employment history</Trans>
      </h2>
      {periods.status === "loading" && (
        <p role="status">
          <Trans>Loading employment periods…</Trans>
        </p>
      )}
      {periods.status === "unavailable" && (
        <p role="alert">
          <Trans>Employment periods are unavailable.</Trans>
        </p>
      )}
      {periods.status === "ready" &&
        (periods.value.length === 0 ? (
          <p>
            <Trans>No employment periods are visible.</Trans>
          </p>
        ) : (
          <>
            <ul className="divide-y rounded-lg border">
              {periods.value.map((period) => (
                <li
                  key={period.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                >
                  <div className="space-y-1">
                    <Badge>
                      {_(periodStatus[classifyPeriod(period, now)])}
                    </Badge>
                    <p>
                      {formatDateTime(period.valid_from, i18n.locale)}
                      {" – "}
                      {period.valid_until
                        ? formatDateTime(period.valid_until, i18n.locale)
                        : _(msg`Open ended`)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      setInstant(
                        classifyPeriod(period, now) === "current"
                          ? now
                          : period.valid_from
                      )
                    }
                  >
                    <Trans>Inspect period</Trans>
                  </Button>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted-foreground">
              <Trans>
                A confirmed employment end requires a separate evidenced
                decision.
              </Trans>
            </p>
            <form
              key={instant}
              onSubmit={inspect}
              className="flex flex-wrap items-end gap-3"
            >
              <Field>
                <FieldLabel htmlFor="employment-inspect-at">
                  <Trans>Inspect employment at (UTC)</Trans>
                </FieldLabel>
                <Input
                  id="employment-inspect-at"
                  type="datetime-local"
                  step={1}
                  name="effective_at"
                  defaultValue={utcDateTime(new Date(instant))}
                  required
                />
              </Field>
              <Button type="submit" variant="outline">
                <Trans>Inspect</Trans>
              </Button>
            </form>
            {inspectionError && (
              <p role="alert">
                <Trans>Enter a valid UTC date and time.</Trans>
              </p>
            )}
            <EmploymentSnapshot
              key={revision}
              employeeId={employeeId}
              periodId={periodAtInstant?.id}
              instant={instant}
            />
          </>
        ))}
      {canManage && mode === null && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setMode("period")}>
            <Trans>Add employment period</Trans>
          </Button>
          {periods.status === "ready" && periods.value.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setMode("transfer")}
            >
              <Trans>Schedule establishment transfer</Trans>
            </Button>
          )}
        </div>
      )}
      {canManage && mode && (
        <EmploymentChange
          employeeId={employeeId}
          mode={mode}
          onCancel={() => setMode(null)}
          onSaved={(at) => {
            setInstant(at);
            setRevision((value) => value + 1);
            setMode(null);
          }}
        />
      )}
    </div>
  );
}
