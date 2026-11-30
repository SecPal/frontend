// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { AuthApiError } from "@/services/AuthApiError";

type Operation = (signal: AbortSignal) => Promise<void>;

export function useIdentitySubmission() {
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<
    "accepted" | "unavailable" | "invalid" | "retry" | null
  >(null);

  useEffect(() => () => active.current?.abort(), []);

  async function submit(operation: Operation, onSuccess?: () => void) {
    if (active.current !== null) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setResult(null);
    try {
      await operation(controller.signal);
      if (controller.signal.aborted) return;
      setResult("accepted");
      onSuccess?.();
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = error instanceof AuthApiError ? error.status : undefined;
      setResult(
        status === 409 ? "unavailable" : status === 422 ? "invalid" : "retry"
      );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return { pending, result, submit, clearFeedback: () => setResult(null) };
}
