// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { Trans } from "@lingui/react/macro";
import { formatBusinessAddress } from "@/lib/businessAddress";
import { listEstablishments } from "@/services/establishmentApi";
import type { components } from "@/types/api/flatResources.generated";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
} from "@/ui";

type Establishment = components["schemas"]["Establishment"];
type Catalog =
  | { status: "loading" | "unavailable" }
  | { status: "ready"; items: Establishment[] };

export function OrganizationPage() {
  const [catalog, setCatalog] = useState<Catalog>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    void listEstablishments(signal)
      .then((items) => {
        if (!signal.aborted) setCatalog({ status: "ready", items });
      })
      .catch(() => {
        if (!signal.aborted) setCatalog({ status: "unavailable" });
      });

    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setCatalog({ status: "loading" });
    setAttempt((previous) => previous + 1);
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">
        <Trans>Establishments</Trans>
      </h1>
      {catalog.status === "loading" && (
        <p role="status" className="flex items-center gap-2">
          <Trans>Loading establishments…</Trans>
        </p>
      )}
      {catalog.status === "unavailable" && (
        <div className="space-y-3">
          <Alert>
            <AlertDescription role="alert">
              <Trans>Establishments are unavailable.</Trans>
            </AlertDescription>
          </Alert>
          <Button type="button" variant="outline" onClick={retry}>
            <Trans>Retry</Trans>
          </Button>
        </div>
      )}
      {catalog.status === "ready" &&
        (catalog.items.length === 0 ? (
          <p>
            <Trans>No establishments are visible.</Trans>
          </p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {catalog.items.map((item) => (
              <li key={item.id}>
                <Card>
                  <CardContent className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{item.name}</h2>
                      {item.code && <Badge>{item.code}</Badge>}
                      {item.closed_at && (
                        <Badge>
                          <Trans>Closed</Trans>
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {formatBusinessAddress(item.address)}
                    </p>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

export default OrganizationPage;
