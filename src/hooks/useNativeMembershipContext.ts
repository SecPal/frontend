// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useRef, useState } from "react";
import type { MembershipContext } from "@/types/api";
import {
  getSelectedActiveMembership,
  type User,
} from "../contexts/auth-context";
import { awaitAbortable, throwIfAborted } from "../lib/abortablePromise";
import { authLifecycle } from "../lib/authLifecycle";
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
          setState({
            user,
            context,
            generation: context ? String(++generation.current) : null,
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

    const refresh = () => {
      request.current?.abort();
      setState(undefined);
      if (isAvailable()) void reconcile();
    };

    let active = true;
    queueMicrotask(() => {
      if (active) void reconcile();
    });
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      request.current?.abort();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reconcile, transport, user]);

  const current = isAvailable() && state?.user === user ? state : undefined;
  return {
    context: current?.context ?? null,
    generation: current?.generation ?? null,
    isChanging: !!(user && transport && isAvailable() && !current),
    select: transport ? reconcile : undefined,
  };
}
