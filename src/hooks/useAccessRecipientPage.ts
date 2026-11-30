// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import type { AccessRecipientPage } from "@/types/api";
import { authLifecycle } from "../lib/authLifecycle";
import { listAccessRecipients } from "../services/accessAssignmentsApi";
import { isOnline, sessionEvents } from "../services/sessionEvents";
import { useAuth } from "./useAuth";

export function useAccessAdministrationContext() {
  const auth = useAuth();
  const selected = auth.membershipContext?.memberships.find(
    ({ selected, status }) => selected && status === "active"
  );
  const authorization = auth.uiAuthorization?.authorization;
  if (
    auth.isMembershipChanging ||
    !selected ||
    !authorization ||
    authorization.context.membership_id !== selected.membership_id ||
    Object.values(authorization.administration).every(
      (value) => value === "none"
    )
  ) {
    return null;
  }

  return {
    id: selected.membership_id,
    generation: auth.membershipGeneration,
    administration: authorization.administration,
  };
}

type Status =
  | { status: "loading"; page: null }
  | { status: "revalidating"; page: null }
  | { status: "unavailable"; page: null }
  | { status: "ready"; page: AccessRecipientPage };

export function useAccessRecipientPage(
  activeId: string | null,
  generation: string | null | undefined,
  search: string,
  after?: string,
  onResult?: (page: AccessRecipientPage | null) => void
): Status {
  const key = useMemo(
    () => ({ activeId, generation, search, after }),
    [activeId, generation, search, after]
  );
  const [result, setResult] = useState<{ key: typeof key; value: Status }>();

  useEffect(() => {
    const { activeId, search, after } = key;
    if (!activeId) return;
    const membershipId: string = activeId;

    const ownsGeneration = authLifecycle.observeAuthenticatedGeneration();
    let request: AbortController | undefined;
    let active = true;
    let lastValid = 0;
    const revalidate = () =>
      setResult({ key, value: { status: "revalidating", page: null } });

    function load() {
      if (request || !active || !ownsGeneration() || !isOnline()) return;
      const controller = new AbortController();
      request = controller;
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(5_000),
      ]);
      const ownsRequest = () =>
        active && request === controller && ownsGeneration() && isOnline();

      void listAccessRecipients(membershipId, { search, after }, signal)
        .then((page) => {
          if (ownsRequest() && !signal.aborted) {
            lastValid = performance.now();
            setResult({ key, value: { status: "ready", page } });
            onResult?.(page);
          }
        })
        .catch(() => {
          if (ownsRequest()) {
            lastValid = 0;
            setResult({ key, value: { status: "unavailable", page: null } });
            onResult?.(null);
          }
        })
        .finally(() => {
          if (request === controller) request = undefined;
        });
    }

    function refresh() {
      if (document.visibilityState !== "visible") return;
      if (lastValid > 0 && performance.now() - lastValid >= 10_000)
        revalidate();
      load();
    }

    load();
    const timer = setInterval(refresh, 5_000);
    document.addEventListener("visibilitychange", refresh);
    const unsubscribe = sessionEvents.on("session:authorization-denied", () => {
      request?.abort();
      request = undefined;
      revalidate();
      load();
    });
    return () => {
      active = false;
      request?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      unsubscribe();
    };
  }, [key, onResult]);

  if (!activeId) return { status: "unavailable", page: null };
  return result?.key === key ? result.value : { status: "loading", page: null };
}
