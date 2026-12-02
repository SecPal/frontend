// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import type { UiAuthorizationContext } from "@/types/api";
import { authLifecycle } from "../lib/authLifecycle";
import { isOnline, sessionEvents } from "../services/sessionEvents";

type BoundProjection = { context: UiAuthorizationContext };
type ReadProjection<T> = (signal: AbortSignal) => Promise<T | null>;

export interface UiProjectionState<T> {
  status: "loading" | "ready" | "unavailable";
  authorization: T | null;
}

const loading = { status: "loading", authorization: null } as const;
const unavailable = { status: "unavailable", authorization: null } as const;
const retryDelayMs = 5_000;
const requestDeadlineMs = 8_000;

export function useBoundUiAuthorization<T extends BoundProjection>(
  membershipId: string | null,
  generation: string | null | undefined,
  target: string,
  read: ReadProjection<T>
): UiProjectionState<T> {
  const scope = useMemo(
    () => (membershipId === null ? null : { membershipId, generation, target }),
    [membershipId, generation, target]
  );
  const [state, setState] = useState<{
    scope: typeof scope;
    projection: UiProjectionState<T>;
  }>();

  useEffect(() => {
    if (scope === null) {
      return;
    }

    const { membershipId } = scope;
    const ownsGeneration = authLifecycle.observeAuthenticatedGeneration();
    let request: AbortController | undefined;
    let refresh: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let leaseExpiresAt = 0;
    let active = true;
    const isCurrent = () => active && ownsGeneration() && isOnline();

    const publish = (projection: UiProjectionState<T>) =>
      setState({ scope, projection });

    function clearLease() {
      clearTimeout(expiry);
      leaseExpiresAt = 0;
    }

    function load() {
      clearTimeout(refresh);
      if (request || !isCurrent() || document.visibilityState === "hidden") {
        return;
      }

      const owner = new AbortController();
      request = owner;
      const started = performance.now();
      const signal = AbortSignal.any([
        owner.signal,
        AbortSignal.timeout(requestDeadlineMs),
      ]);
      const stillOwns = () =>
        request === owner && !owner.signal.aborted && isCurrent();

      void read(signal)
        .then((projection) => {
          if (!stillOwns()) {
            return;
          }
          if (
            signal.aborted ||
            (projection && projection.context.membership_id !== membershipId)
          ) {
            throw new Error("UI authorization belongs to a different context.");
          }
          clearLease();
          if (projection === null) {
            publish({ status: "ready", authorization: null });
            refresh = setTimeout(load, retryDelayMs);
            return;
          }

          const { checked_at, expires_at } = projection.context;
          // The wire timestamps round down to whole seconds. Reserve one second
          // and the full request duration so that we do not overrun the lease.
          const now = performance.now();
          const remaining =
            Date.parse(expires_at) -
            Date.parse(checked_at) -
            1_000 -
            (now - started);
          if (remaining <= 0) {
            publish(unavailable);
            refresh = setTimeout(load, retryDelayMs);
            return;
          }

          leaseExpiresAt = now + remaining;
          publish({ status: "ready", authorization: projection });
          expiry = setTimeout(() => {
            if (isCurrent()) {
              clearLease();
              publish(unavailable);
            }
          }, remaining);
          refresh = setTimeout(load, Math.max(250, remaining * 0.75));
        })
        .catch(() => {
          if (stillOwns()) {
            clearLease();
            publish(unavailable);
            refresh = setTimeout(load, retryDelayMs);
          }
        })
        .finally(() => {
          if (request === owner) {
            request = undefined;
          }
        });
    }

    function invalidate(delayMs: number) {
      if (!isCurrent()) {
        return;
      }
      clearLease();
      clearTimeout(refresh);
      request?.abort();
      request = undefined;
      publish(unavailable);
      refresh = setTimeout(load, delayMs);
    }

    load();
    const unsubscribe = sessionEvents.on("session:authorization-denied", () =>
      invalidate(500)
    );
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        request?.abort();
        request = undefined;
        clearTimeout(refresh);
        return;
      }
      if (performance.now() < leaseExpiresAt) {
        load();
      } else {
        invalidate(0);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      active = false;
      request?.abort();
      clearTimeout(refresh);
      clearLease();
      unsubscribe();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [scope, read]);

  if (scope === null) {
    return unavailable;
  }
  return state?.scope === scope ? state.projection : loading;
}
