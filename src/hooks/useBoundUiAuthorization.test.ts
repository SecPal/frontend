// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResourceUiAuthorization } from "@/types/api";
import { sessionEvents } from "../services/sessionEvents";
import { useBoundUiAuthorization } from "./useBoundUiAuthorization";

const first = "0193c0c4-9c00-7000-8000-000000000001";
const second = "0193c0c4-9c00-7000-8000-000000000002";
const projection = (membership_id = first): ResourceUiAuthorization => ({
  context: {
    membership_id,
    checked_at: "2026-11-30T07:00:00Z",
    expires_at: "2026-11-30T07:00:03Z",
  },
  actions: ["customers.delete"],
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("credential-bound UI authorization", () => {
  it("ignores an old resource response after a membership switch, even if it finishes last", async () => {
    const stale = deferred<ResourceUiAuthorization>();
    const read = vi
      .fn()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue(projection(second));
    const { result, rerender } = renderHook(
      ({ membershipId, generation }) =>
        useBoundUiAuthorization(membershipId, generation, "customer", read),
      { initialProps: { membershipId: first, generation: "first" } }
    );

    expect(result.current.status).toBe("loading");
    const firstSignal = read.mock.calls[0]?.[0] as AbortSignal | undefined;
    rerender({ membershipId: second, generation: "second" });
    expect(firstSignal?.aborted).toBe(true);
    await waitFor(() =>
      expect(result.current.authorization).toEqual(projection(second))
    );
    await act(async () => stale.resolve(projection()));
    expect(result.current.authorization).toEqual(projection(second));
  });

  it("rejects the wrong membership even on a request for the current credential", async () => {
    const read = vi.fn().mockResolvedValue(projection(second));
    const { result } = renderHook(() =>
      useBoundUiAuthorization(first, null, "customer", read)
    );

    await waitFor(() => expect(result.current.status).toBe("unavailable"));
    expect(result.current.authorization).toBeNull();
  });

  it("ends the local lease even when an early refresh never completes", async () => {
    vi.useFakeTimers();
    const refresh = deferred<ResourceUiAuthorization>();
    const read = vi
      .fn()
      .mockResolvedValueOnce(projection())
      .mockReturnValue(refresh.promise);
    const { result } = renderHook(() =>
      useBoundUiAuthorization(first, null, "customer", read)
    );

    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.authorization).toEqual(projection());
    await act(async () => vi.advanceTimersByTimeAsync(1_600));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.authorization).toEqual(projection());
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(result.current.authorization).toBeNull();
  });

  it("preserves a valid lease while revalidating when the tab becomes visible", async () => {
    vi.useFakeTimers();
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    const refresh = deferred<ResourceUiAuthorization>();
    const read = vi
      .fn<(signal: AbortSignal) => Promise<ResourceUiAuthorization | null>>()
      .mockResolvedValueOnce(projection())
      .mockReturnValue(refresh.promise);
    const { result } = renderHook(() =>
      useBoundUiAuthorization(first, null, "customer", read)
    );

    try {
      await act(async () => vi.advanceTimersByTimeAsync(0));
      expect(result.current.authorization).toEqual(projection());
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(result.current.authorization).toEqual(projection());
      expect(read).toHaveBeenCalledTimes(2);
      await act(async () => refresh.resolve({ ...projection(), actions: [] }));
      expect(result.current.authorization?.actions).toEqual([]);
    } finally {
      visibility.mockRestore();
    }
  });

  it("invalidates immediately on an API authorization denial and reloads without reusing the result", async () => {
    vi.useFakeTimers();
    const read = vi
      .fn()
      .mockResolvedValueOnce(projection())
      .mockResolvedValue(null);
    const { result } = renderHook(() =>
      useBoundUiAuthorization(first, null, "customer", read)
    );

    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.authorization).toEqual(projection());
    act(() => sessionEvents.emit("session:authorization-denied"));
    expect(result.current.authorization).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual({ status: "ready", authorization: null });
  });
});
