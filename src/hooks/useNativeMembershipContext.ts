// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useRef, useState } from "react";
import type { MembershipContext } from "@/types/api";
import {
  getSelectedActiveMembership,
  type User,
} from "../contexts/auth-context";
import { awaitAbortable, throwIfAborted } from "../lib/abortablePromise";
import { authLifecycle, type AuthLifecycleOwner } from "../lib/authLifecycle";
import type { NativeMembershipTransport } from "../services/authTransport";
import { isOnline } from "../services/sessionEvents";
import { resetPrefetchCache } from "./usePrefetch";

const readDeadlineMs = 8_000;

function isAvailable() {
  return isOnline() && document.visibilityState !== "hidden";
}

export function useNativeMembershipContext(
  transport: NativeMembershipTransport | undefined,
  user: User | null
) {
  const [state, setState] = useState<{
    user: User;
    transport: NativeMembershipTransport;
    owner: AuthLifecycleOwner;
    ownsSession: () => boolean;
    context: MembershipContext | null;
    generation: string | null;
  }>();
  const request = useRef<AbortController | null>(null);
  const selection = useRef<Promise<MembershipContext> | null>(null);
  const generation = useRef(0);

  const reconcile = useCallback(
    async (membershipId?: string) => {
      const switching = membershipId !== undefined;
      const pending = selection.current;
      const owner = authLifecycle.current();
      const ownsSession = authLifecycle.observeAuthenticatedGeneration();
      const mayRead = () => isAvailable() && ownsSession();
      if (!user || !transport || !mayRead() || (switching && pending)) {
        if (switching) throw new Error("Workspace selection is unavailable.");
        return;
      }

      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const isCurrent = () => !controller.signal.aborted && mayRead();
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(readDeadlineMs),
      ]);
      const readContext = () => {
        throwIfAborted(signal);
        return awaitAbortable(transport.getContext(), signal);
      };
      const publish = (context: MembershipContext | null) => {
        if (isCurrent()) {
          const nextGeneration = context ? String(++generation.current) : null;
          setState((previous) => {
            const sameSelection =
              !switching &&
              context !== null &&
              previous?.context != null &&
              previous.user === user &&
              previous.transport === transport &&
              previous.owner === owner &&
              previous.ownsSession() &&
              getSelectedActiveMembership(previous.context)?.membership_id ===
                getSelectedActiveMembership(context)?.membership_id;
            return {
              user,
              transport,
              owner,
              ownsSession,
              context,
              generation: sameSelection ? previous.generation : nextGeneration,
            };
          });
        }
      };

      if (switching) {
        setState(undefined);
        resetPrefetchCache();
        const transition = transport.select(membershipId);
        selection.current = transition;
        try {
          // The native side owns the rotation. Do not start a reconciliation
          // read while that operation can still change the bearer.
          const context = await transition;
          if (
            getSelectedActiveMembership(context)?.membership_id !== membershipId
          ) {
            throw new Error("The selected workspace could not be verified.");
          }
          publish(context);
          return;
        } catch (error) {
          if (isCurrent()) publish(await readContext().catch(() => null));
          throw error;
        } finally {
          selection.current = null;
        }
      }

      try {
        if (pending) {
          await awaitAbortable(
            pending.catch(() => null),
            signal
          );
        }
        publish(await readContext());
      } catch {
        publish(null);
      }
    },
    [transport, user]
  );

  useEffect(() => {
    if (!user || !transport) return;

    const refreshAvailability = () => {
      request.current?.abort();
      setState(undefined);
      if (isAvailable()) void reconcile();
    };
    const reconcileVisibility = () => {
      request.current?.abort();
      if (isAvailable()) void reconcile();
    };

    let active = true;
    queueMicrotask(() => {
      if (active) void reconcile();
    });
    window.addEventListener("online", refreshAvailability);
    window.addEventListener("offline", refreshAvailability);
    document.addEventListener("visibilitychange", reconcileVisibility);
    return () => {
      active = false;
      request.current?.abort();
      window.removeEventListener("online", refreshAvailability);
      window.removeEventListener("offline", refreshAvailability);
      document.removeEventListener("visibilitychange", reconcileVisibility);
    };
  }, [reconcile, transport, user]);

  const current =
    isOnline() &&
    state?.user === user &&
    state.transport === transport &&
    state.ownsSession()
      ? state
      : undefined;
  return {
    context: current?.context ?? null,
    generation: current?.generation ?? null,
    isChanging: !!(user && transport && isAvailable() && !current),
    select: transport ? reconcile : undefined,
  };
}
