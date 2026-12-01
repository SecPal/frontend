// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useRef, useState } from "react";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import {
  downloadPersonnelEvidence,
  listPersonnelEvidence,
} from "@/services/employmentApi";
import type { components } from "@/types/api/flatResources.generated";
import { Button } from "@/ui";
import { useResourceRead } from "@/hooks/useResourceRead";
import { isAndroidSurface } from "@/platform/appSurface";

type Schema = components["schemas"];
type Evidence = Schema["PersonnelEvidence"];

const classifications = {
  agreement: msg`Agreement`,
  qualification: msg`Qualification`,
  identity: msg`Identity document`,
  work_authorization: msg`Work authorization`,
  termination: msg`Employment end`,
  dispute: msg`Dispute`,
  banking: msg`Banking`,
  tax: msg`Tax`,
  health: msg`Health`,
  criminal_records: msg`Criminal record`,
  onboarding: msg`Onboarding`,
} satisfies Record<
  Schema["PersonnelDocumentClassification"],
  ReturnType<typeof msg>
>;

function EvidenceDownload({
  employeeId,
  item,
}: {
  employeeId: string;
  item: Evidence;
}) {
  const active = useRef<AbortController | null>(null);
  const [state, setState] = useState<"idle" | "pending" | "unavailable">(
    "idle"
  );

  useEffect(() => () => active.current?.abort(), []);

  async function download() {
    if (active.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setState("pending");
    try {
      const file = await downloadPersonnelEvidence(employeeId, item.id, signal);
      if (signal.aborted) return;
      const url = URL.createObjectURL(file);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download =
          (item.file_name ?? "document").split(/[\\/]/u).pop() || "document";
        link.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      }
      setState("idle");
    } catch {
      if (!signal.aborted) setState("unavailable");
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  return (
    <div>
      <Button
        type="button"
        variant="outline"
        disabled={state === "pending"}
        onClick={() => void download()}
      >
        <Trans>Request download</Trans>
      </Button>
      {state === "unavailable" && (
        <p role="alert">
          <Trans>This document is unavailable for download.</Trans>
        </p>
      )}
    </div>
  );
}

function EvidenceItem({
  employeeId,
  item,
}: {
  employeeId: string;
  item: Evidence;
}) {
  const { _ } = useLingui();

  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium">
            {item.title ?? item.file_name ?? _(msg`Untitled document`)}
          </p>
          <p className="text-sm text-muted-foreground">
            {_(classifications[item.classification])}
          </p>
        </div>
        {!isAndroidSurface && (
          <EvidenceDownload employeeId={employeeId} item={item} />
        )}
      </div>
    </li>
  );
}

export function PersonnelEvidencePanel({ employeeId }: { employeeId: string }) {
  const read = useCallback(
    (signal: AbortSignal) => listPersonnelEvidence(employeeId, signal),
    [employeeId]
  );
  const evidence = useResourceRead(read);

  if (evidence.status === "loading")
    return (
      <p role="status">
        <Trans>Loading documents…</Trans>
      </p>
    );
  if (evidence.status === "unavailable")
    return (
      <p role="alert">
        <Trans>Documents are unavailable.</Trans>
      </p>
    );
  if (evidence.status === "ready" && evidence.value.length > 0) {
    return (
      <ul className="divide-y rounded-lg border">
        {evidence.value.map((item) => (
          <EvidenceItem key={item.id} employeeId={employeeId} item={item} />
        ))}
      </ul>
    );
  }
  return (
    <p>
      <Trans>No documents are visible.</Trans>
    </p>
  );
}
