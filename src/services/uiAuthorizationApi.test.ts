// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipUiAuthorization } from "@/types/api";
import { apiFetch } from "./csrf";
import {
  getMembershipUiAuthorization,
  getResourceUiAuthorization,
} from "./uiAuthorizationApi";

vi.mock("./csrf");

const id = "0193c0c4-9c00-7000-8000-000000000001";
const fixture: MembershipUiAuthorization = {
  context: {
    membership_id: id,
    checked_at: "2026-11-30T07:00:00Z",
    expires_at: "2026-11-30T07:00:30Z",
  },
  collections: {
    customers: "scoped",
    sites: "scoped",
    employees: "none",
    establishments: "none",
    activity_logs: "none",
  },
  targetless_actions: [],
  administration: {
    read: "none",
    assign_permission: "none",
    assign_role: "none",
    assign_scope: "none",
    revoke: "none",
  },
};

beforeEach(() => vi.resetAllMocks());

describe("membership UI authorization transport", () => {
  it("requests current summary without cache and preserves scoped coverage", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json({ authorization: fixture })
    );
    const signal = new AbortController().signal;

    await expect(getMembershipUiAuthorization(signal)).resolves.toEqual(
      fixture
    );
    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringMatching(
        /\/v1\/auth\/membership-context\/ui-authorization$/
      ),
      expect.objectContaining({ cache: "no-store", signal })
    );
  });

  it.each([
    {
      ...fixture,
      context: { ...fixture.context, expires_at: "2026-11-30T07:00:31Z" },
    },
    {
      ...fixture,
      context: { ...fixture.context, checked_at: "2026-11-31T07:00:00Z" },
    },
    { ...fixture, targetless_actions: ["customers.*"] },
    { ...fixture, collections: { ...fixture.collections, customers: "write" } },
    { ...fixture, scope_ids: [id] },
  ])("fails closed on an invalid summary", async (authorization) => {
    vi.mocked(apiFetch).mockResolvedValue(Response.json({ authorization }));

    await expect(
      getMembershipUiAuthorization(new AbortController().signal)
    ).rejects.toThrow("Invalid membership UI authorization");
  });

  it("distinguishes an allowed read-only resource from an unavailable resource", async () => {
    const allowed = { context: fixture.context, actions: [] };
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(Response.json({ authorization: allowed }))
      .mockResolvedValueOnce(Response.json({ authorization: null }));
    const signal = new AbortController().signal;

    await expect(
      getResourceUiAuthorization("customer", id, signal)
    ).resolves.toEqual(allowed);
    await expect(
      getResourceUiAuthorization("customer", id, signal)
    ).resolves.toBeNull();
  });

  it("rejects unrelated actions and avoids requests for invalid resource IDs", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json({
        authorization: {
          context: fixture.context,
          actions: ["employees.delete"],
        },
      })
    );
    const signal = new AbortController().signal;

    await expect(
      getResourceUiAuthorization("customer", id, signal)
    ).rejects.toThrow("Invalid membership UI authorization");
    await expect(
      getResourceUiAuthorization("customer", "../other", signal)
    ).resolves.toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
