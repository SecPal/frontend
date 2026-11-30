// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AccessAssignmentListEntry,
  AccessRecipient,
  AccessRecipientPage,
  MembershipUiAuthorization,
} from "@/types/api";
import type { AuthContextType } from "../../contexts/auth-context";
import { useAuth } from "../../hooks/useAuth";
import {
  createAccessAssignment,
  listAccessAssignments,
  listAccessRecipients,
  revokeAccessAssignment,
} from "../../services/accessAssignmentsApi";
import { AuthApiError } from "../../services/AuthApiError";
import AccessAdministrationPage from "./AccessAdministrationPage";

vi.mock("../../hooks/useAuth");
vi.mock("../../services/accessAssignmentsApi");

const activeId = "0193c0c4-9c00-7000-8000-000000000001";
const recipient: AccessRecipient = {
  membership_id: "0193c0c4-9c00-7000-8000-000000000002",
  display_name: "Future auditor",
  status: "planned",
};
const assignment: AccessAssignmentListEntry = {
  id: "0193c0c4-9c00-7000-8000-000000000003",
  grant: {
    right: { kind: "permission", name: "reports.view" },
    scopes: [{ kind: "tenant" }],
    valid_from: "2026-12-01T08:00:00Z",
    valid_until: null,
  },
  revoked_at: null,
  revocable: true,
};
const authorization: MembershipUiAuthorization = {
  context: {
    membership_id: activeId,
    checked_at: "2026-11-30T07:00:00Z",
    expires_at: "2026-11-30T07:00:30Z",
  },
  collections: {
    customers: "none",
    sites: "none",
    employees: "none",
    establishments: "none",
    activity_logs: "none",
  },
  targetless_actions: [],
  administration: {
    read: "tenant",
    assign_permission: "tenant",
    assign_role: "none",
    assign_scope: "tenant",
    revoke: "scoped",
  },
};
const i18n = setupI18n({ locale: "en", messages: { en: {} } });

function mockAuthority(
  administration: MembershipUiAuthorization["administration"]
) {
  const auth = {
    membershipContext: {
      preference: "ask",
      memberships: [
        {
          membership_id: activeId,
          selected: true,
          status: "active",
          tenant_name: "Example",
        },
      ],
    },
    uiAuthorization: {
      status: "ready",
      authorization: { ...authorization, administration },
    },
  } satisfies Pick<AuthContextType, "membershipContext" | "uiAuthorization">;
  vi.mocked(useAuth).mockReturnValue(auth as AuthContextType);
}

function showPage(
  administration: MembershipUiAuthorization["administration"] = authorization.administration
) {
  mockAuthority(administration);
  const view = () => (
    <I18nProvider i18n={i18n}>
      <MemoryRouter>
        <AccessAdministrationPage />
      </MemoryRouter>
    </I18nProvider>
  );
  const rendered = render(view());
  return (next: MembershipUiAuthorization["administration"]) => {
    mockAuthority(next);
    rendered.rerender(view());
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listAccessRecipients).mockResolvedValue({
    active_membership_id: activeId,
    data: [recipient],
    next_cursor: null,
  });
  vi.mocked(listAccessAssignments).mockResolvedValue([]);
  vi.mocked(createAccessAssignment).mockResolvedValue(assignment);
  vi.mocked(revokeAccessAssignment).mockResolvedValue(undefined);
});

describe("access administration recipient selection", () => {
  it("grants the first assignment to an authorized planned recipient", async () => {
    const user = userEvent.setup();
    showPage();
    await user.click(
      await screen.findByRole("button", { name: /Future auditor/ })
    );
    await screen.findByText("No visible assignments.");
    expect(
      screen.queryByRole("option", { name: "Role" })
    ).not.toBeInTheDocument();
    await user.type(
      screen.getByLabelText("Permission or role name"),
      "reports.view"
    );
    await user.selectOptions(screen.getByLabelText("Scope type"), "tenant");
    await user.click(screen.getByRole("button", { name: "Grant access" }));

    await waitFor(() =>
      expect(createAccessAssignment).toHaveBeenCalledWith(
        recipient.membership_id,
        expect.objectContaining({
          right: { kind: "permission", name: "reports.view" },
          scopes: [{ kind: "tenant" }],
        }),
        expect.any(AbortSignal)
      )
    );
  });

  it("keeps one assignment with multiple scoped targets and excludes the tenant option for a restricted administrator", async () => {
    const user = userEvent.setup();
    showPage({
      read: "none",
      assign_permission: "scoped",
      assign_role: "none",
      assign_scope: "scoped",
      revoke: "none",
    });
    await user.click(
      await screen.findByRole("button", { name: /Future auditor/ })
    );
    await user.type(
      await screen.findByLabelText("Permission or role name"),
      "sites.read"
    );
    const first = screen.getByLabelText("Scope type");
    expect(
      within(first).queryByRole("option", { name: "Entire workspace" })
    ).not.toBeInTheDocument();
    await user.selectOptions(first, "customer");
    await user.type(screen.getByLabelText("Scope identifier"), activeId);
    await user.click(screen.getByRole("button", { name: "Add scope" }));
    const secondScope = screen.getAllByLabelText("Scope type")[1];
    if (!secondScope) throw new Error("Missing second scope");
    await user.selectOptions(secondScope, "site");
    const secondTarget = screen.getAllByLabelText("Scope identifier")[1];
    if (!secondTarget) throw new Error("Missing second scope identifier");
    await user.type(secondTarget, assignment.id);
    await user.click(screen.getByRole("button", { name: "Grant access" }));

    await waitFor(() =>
      expect(createAccessAssignment).toHaveBeenCalledWith(
        recipient.membership_id,
        expect.objectContaining({
          scopes: [
            { kind: "customer", target_id: activeId },
            { kind: "site", target_id: assignment.id },
          ],
        }),
        expect.any(AbortSignal)
      )
    );
    expect(listAccessAssignments).not.toHaveBeenCalled();
  });

  it("rejects stale recipient selection before sending an assignment mutation", async () => {
    const user = userEvent.setup();
    showPage();
    await user.click(
      await screen.findByRole("button", { name: /Future auditor/ })
    );
    await user.type(
      await screen.findByLabelText("Permission or role name"),
      "reports.view"
    );
    await user.selectOptions(screen.getByLabelText("Scope type"), "tenant");
    vi.mocked(listAccessRecipients).mockResolvedValue({
      active_membership_id: activeId,
      data: [],
      next_cursor: null,
    });
    await user.click(screen.getByRole("button", { name: "Grant access" }));

    await screen.findByText("This recipient is no longer available.");
    expect(createAccessAssignment).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Grant access" })
    ).not.toBeInTheDocument();
  });

  it("offers revocation exclusively for assignments the API marks revocable", async () => {
    const user = userEvent.setup();
    vi.mocked(listAccessAssignments).mockResolvedValue([
      assignment,
      { ...assignment, id: activeId, revocable: false },
    ]);
    showPage();
    await user.click(
      await screen.findByRole("button", { name: /Future auditor/ })
    );
    await user.click(
      await screen.findByRole("button", { name: "Revoke access" })
    );
    expect(
      screen.queryByRole("button", { name: "Revoke access" })
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Confirm revocation" })
    );
    await waitFor(() =>
      expect(revokeAccessAssignment).toHaveBeenCalledWith(
        recipient.membership_id,
        assignment.id,
        expect.any(AbortSignal)
      )
    );
  });

  it("shows no recipients or controls when discovery is denied", async () => {
    vi.mocked(listAccessRecipients).mockRejectedValue(
      new AuthApiError("Denied", undefined, 403)
    );
    showPage();
    await screen.findByRole("heading", { name: "Access Denied" });
    expect(
      screen.queryByRole("button", { name: /Future auditor|Grant access/ })
    ).not.toBeInTheDocument();
  });

  it("switches to the remaining authorized right type when permission assignment is revoked", async () => {
    const user = userEvent.setup();
    const update = showPage();
    await user.click(
      await screen.findByRole("button", { name: /Future auditor/ })
    );
    await screen.findByLabelText("Right type");
    await user.type(
      screen.getByLabelText("Permission or role name"),
      "reports.view"
    );
    update({
      ...authorization.administration,
      assign_permission: "none",
      assign_role: "tenant",
    });
    expect(screen.getByLabelText("Right type")).toHaveValue("role");
    expect(screen.getByLabelText("Permission or role name")).toHaveValue("");
    await user.type(
      screen.getByLabelText("Permission or role name"),
      "reports-auditor"
    );
    await user.selectOptions(screen.getByLabelText("Scope type"), "tenant");
    await user.click(screen.getByRole("button", { name: "Grant access" }));
    await waitFor(() =>
      expect(createAccessAssignment).toHaveBeenCalledWith(
        recipient.membership_id,
        expect.objectContaining({
          right: { kind: "role", name: "reports-auditor" },
        }),
        expect.any(AbortSignal)
      )
    );
  });

  it("keeps the recipient draft while old discovery data is being revalidated", async () => {
    const user = userEvent.setup();
    const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    try {
      showPage();
      await user.click(
        await screen.findByRole("button", { name: /Future auditor/ })
      );
      await user.type(
        await screen.findByLabelText("Permission or role name"),
        "customers.read"
      );
      await user.selectOptions(screen.getByLabelText("Scope type"), "customer");
      await user.type(screen.getByLabelText("Scope identifier"), activeId);
      fireEvent.change(
        screen.getByLabelText("Valid until (local time, optional)"),
        {
          target: { value: "2027-03-01T13:30" },
        }
      );

      const pending: Array<(payload: AccessRecipientPage) => void> = [];
      vi.mocked(listAccessRecipients).mockImplementation(
        () => new Promise((resolve) => pending.push(resolve))
      );
      clock.mockReturnValue(12_000);
      fireEvent(document, new Event("visibilitychange"));
      expect(
        screen.queryByRole("button", { name: "Grant access" })
      ).not.toBeInTheDocument();
      expect(createAccessAssignment).not.toHaveBeenCalled();
      expect(pending).toHaveLength(2);

      await act(async () => {
        pending.forEach((resolve) =>
          resolve({
            active_membership_id: activeId,
            data: [recipient],
            next_cursor: null,
          })
        );
        await Promise.resolve();
      });
      expect(
        await screen.findByLabelText("Permission or role name")
      ).toHaveValue("customers.read");
      expect(screen.getByLabelText("Scope type")).toHaveValue("customer");
      expect(screen.getByLabelText("Scope identifier")).toHaveValue(activeId);
      expect(
        screen.getByLabelText("Valid until (local time, optional)")
      ).toHaveValue("2027-03-01T13:30");
    } finally {
      clock.mockRestore();
      visibility.mockRestore();
    }
  });
});
