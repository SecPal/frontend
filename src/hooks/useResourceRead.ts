// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";

type ResourceRead<T> = (signal: AbortSignal) => Promise<T>;

type Result<T> =
  { status: "loading" | "unavailable" } | { status: "ready"; value: T };

export function useResourceRead<T>(
  read: ResourceRead<T>,
  revision = 0
): Result<T> {
  const [state, setState] = useState<{
    read: ResourceRead<T>;
    revision: number;
    result: Result<T>;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    void read(signal)
      .then((value) => {
        if (!signal.aborted)
          setState({ read, revision, result: { status: "ready", value } });
      })
      .catch(() => {
        if (!signal.aborted)
          setState({ read, revision, result: { status: "unavailable" } });
      });

    return () => controller.abort();
  }, [read, revision]);

  return state?.read === read && state.revision === revision
    ? state.result
    : { status: "loading" };
}
