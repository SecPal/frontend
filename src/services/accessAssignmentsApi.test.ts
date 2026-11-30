// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccessAssignment, AccessGrant } from "@/types/api";
import {
  createAccessAssignment,
  listAccessAssignments,
  listAccessRecipients,
  revokeAccessAssignment,
} from "./accessAssignmentsApi";
import { apiFetch } from "./csrf";

vi.mock("./csrf");
afterEach(() => vi.resetAllMocks());

const membershipId = "0193c0c4-9c00-7000-8000-000000000001";
const assignmentId = "0193c0c4-9c00-7000-8000-000000000002";
const grant: AccessGrant = {
  right: { kind: "permission", name: "sites.read" },
  scopes: [
    { kind: "site", target_id: "0193c0c4-9c00-7000-8000-000000000003" },
    { kind: "site", target_id: "0193c0c4-9c00-7000-8000-000000000004" },
  ],
  valid_from: "2026-12-01T08:00:00Z",
  valid_until: "2026-12-31T08:00:00Z",
};
const assignment: AccessAssignment = {
  id: assignmentId,
  grant,
  revoked_at: null,
};
const listedAssignment = { ...assignment, revocable: true };

describe("access assignment administration transport", () => {
  it("reads the selected recipient's scoped assignments through the session fetch", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json({ data: [listedAssignment] })
    );
    const signal = new AbortController().signal;

    await expect(listAccessAssignments(membershipId, signal)).resolves.toEqual([
      listedAssignment,
    ]);
    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        `/v1/memberships/${membershipId}/access-assignments`
      ),
      expect.objectContaining({ signal, cache: "no-store" })
    );
  });

  it("creates a time-limited grant covering both requested targets atomically", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json(assignment, { status: 201 })
    );
    const signal = new AbortController().signal;

    await expect(
      createAccessAssignment(membershipId, grant, signal)
    ).resolves.toEqual(assignment);
    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        `/v1/memberships/${membershipId}/access-assignments`
      ),
      expect.objectContaining({
        method: "POST",
        signal,
        body: JSON.stringify(grant),
      })
    );
  });

  it("revokes the exact assignment through the selected recipient's endpoint", async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(null, { status: 204 }));
    const signal = new AbortController().signal;

    await expect(
      revokeAccessAssignment(membershipId, assignmentId, signal)
    ).resolves.toBeUndefined();
    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        `/v1/memberships/${membershipId}/access-assignments/${assignmentId}`
      ),
      expect.objectContaining({ method: "DELETE", signal })
    );
  });

  it("retains typed status and code when the server denies a grant", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json(
        { message: "Insufficient permissions", code: "FORBIDDEN" },
        { status: 403 }
      )
    );

    await expect(
      createAccessAssignment(membershipId, grant, new AbortController().signal)
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("rejects invalid response scope and does not request invalid path identifiers", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json({
        data: [
          {
            ...listedAssignment,
            grant: { ...grant, scopes: [{ kind: "site" }] },
          },
        ],
      })
    );
    const signal = new AbortController().signal;

    await expect(listAccessAssignments(membershipId, signal)).rejects.toThrow(
      "Invalid access assignment response"
    );
    await expect(
      revokeAccessAssignment(membershipId, "..", signal)
    ).rejects.toThrow("Invalid access assignment identifier");
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
  it("rejects a recipient page from a different active membership or with extra identity data", async () => {
    const signal = new AbortController().signal;
    const visible = {
      membership_id: assignmentId,
      display_name: "External auditor",
      status: "active",
    };
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(
        Response.json({
          active_membership_id: membershipId,
          data: [visible],
          next_cursor: null,
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          active_membership_id: assignmentId,
          data: [visible],
          next_cursor: null,
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          active_membership_id: membershipId,
          data: [{ ...visible, email: "private@example.test" }],
          next_cursor: null,
        })
      );

    await expect(
      listAccessRecipients(membershipId, { search: "External auditor" }, signal)
    ).resolves.toMatchObject({ data: [visible] });
    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        "/v1/access-administration/recipients?search=External+auditor"
      ),
      expect.objectContaining({ signal, cache: "no-store" })
    );
    await expect(
      listAccessRecipients(membershipId, {}, signal)
    ).rejects.toThrow("Invalid access recipient context");
    await expect(
      listAccessRecipients(membershipId, {}, signal)
    ).rejects.toThrow("Invalid access recipient context");
  });
});
