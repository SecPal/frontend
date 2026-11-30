// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthContextType } from "@/contexts/auth-context";
import { AuthApiError } from "@/services/AuthApiError";
import { getAuthTransport } from "@/services/authTransport";
import type { AuthTransport } from "@/services/authTransport";
import {
  acceptInvitation,
  registerInvitedIdentity,
} from "@/services/identityOperationsApi";
import { IdentityOperationPage } from "./IdentityOperationPage";

vi.mock("@/services/identityOperationsApi", () => ({
  acceptInvitation: vi.fn(),
  registerInvitedIdentity: vi.fn(),
}));
vi.mock("@/services/authTransport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/authTransport")>()),
  getAuthTransport: vi.fn(),
}));

const proof = {
  operationId: "019d30f1-767e-7210-bc31-2b8c1985bb61",
  token: "synthetic-invitation-verifier",
};

function renderInvitation(user: AuthContextType["user"]) {
  const discardProof = vi.fn();
  const auth = {
    user,
    isAuthenticated: !!user,
    isLoading: false,
    bootstrapRecoveryReason: null,
    login: vi.fn(),
    logout: vi.fn(),
    retryBootstrap: vi.fn(),
    hasPermission: vi.fn(),
    hasOrganizationalAccess: vi.fn(),
  } satisfies AuthContextType;
  const tree = (current: AuthContextType["user"]) => (
    <I18nProvider i18n={i18n}>
      <AuthContext.Provider
        value={{ ...auth, user: current, isAuthenticated: !!current }}
      >
        <MemoryRouter>
          <IdentityOperationPage
            kind="invitation"
            proof={proof}
            discardProof={discardProof}
            renderSignIn={(action) => action}
          />
        </MemoryRouter>
      </AuthContext.Provider>
    </I18nProvider>
  );
  const view = render(tree(user));
  return {
    discardProof,
    logout: auth.logout,
    unmount: view.unmount,
    changeAccount: (current: AuthContextType["user"]) =>
      view.rerender(tree(current)),
  };
}

beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.resetAllMocks();
});

function mockServerLogout(logout = vi.fn().mockResolvedValue(undefined)) {
  vi.mocked(getAuthTransport).mockReturnValue({
    kind: "browser-session",
    login: vi.fn(),
    supportsPasskeyLogin: vi.fn(),
    loginWithPasskey: vi.fn(),
    logout: async (completion?: Parameters<AuthTransport["logout"]>[0]) => {
      await logout();
      if (completion && !completion.signal.aborted) {
        await completion.afterRevocation();
      }
    },
    logoutAll: vi.fn(),
    getCurrentUser: vi.fn(),
    isNetworkAvailable: vi.fn(),
  });
  return logout;
}

describe("invitation acceptance", () => {
  it("registers an invitee without requiring an Employee or the mailbox address", async () => {
    vi.mocked(registerInvitedIdentity).mockResolvedValue();
    const { discardProof } = renderInvitation(null);
    const reader = userEvent.setup();
    await reader.click(
      screen.getByRole("button", {
        name: "Create an account with this invitation",
      })
    );
    await reader.type(
      screen.getByLabelText("Display name"),
      "Synthetic Member"
    );
    await reader.type(
      screen.getByLabelText("New password"),
      "Synthetic-new-credential!"
    );
    expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Date of birth")).not.toBeInTheDocument();
    await reader.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText("The request has been completed.")
    ).toBeVisible();
    expect(registerInvitedIdentity).toHaveBeenCalledWith(
      proof.operationId,
      {
        name: "Synthetic Member",
        password: "Synthetic-new-credential!",
        token: proof.token,
      },
      expect.any(AbortSignal)
    );
    expect(discardProof).toHaveBeenCalledTimes(1);
  });

  it.each([
    "wrong account",
    "expired invitation",
    "superseded invitation",
    "replayed invitation",
  ])("shows the same neutral unavailable state for %s", async (reason) => {
    const serverLogout = mockServerLogout();
    vi.mocked(acceptInvitation).mockRejectedValue(
      new AuthApiError(reason, undefined, 409)
    );
    const { discardProof, logout } = renderInvitation({
      id: "synthetic-account",
      name: "Current Person",
      email: "current@secpal.dev",
    });
    const reader = userEvent.setup();
    await reader.click(
      screen.getByRole("button", { name: "Accept invitation" })
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This operation is unavailable."
    );
    expect(screen.queryByText(reason, { exact: true })).not.toBeInTheDocument();
    expect(discardProof).not.toHaveBeenCalled();
    await reader.click(
      screen.getByRole("button", { name: "Sign in with another account" })
    );
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    expect(serverLogout.mock.invocationCallOrder[0]).toBeLessThan(
      logout.mock.invocationCallOrder[0]!
    );
  });

  it("keeps the current account when the server could not revoke its session", async () => {
    mockServerLogout(
      vi
        .fn()
        .mockRejectedValue(
          new AuthApiError("Gateway unavailable.", undefined, 503)
        )
    );
    const { logout, discardProof } = renderInvitation({
      id: "synthetic-account",
      name: "Current Person",
      email: "current@secpal.dev",
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Sign in with another account" })
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The request could not be completed. Please try again."
    );
    expect(logout).not.toHaveBeenCalled();
    expect(discardProof).not.toHaveBeenCalled();
  });

  it("does not clear local auth after leaving during server revocation", async () => {
    let finish: () => void = () => undefined;
    const revocation = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const server = mockServerLogout(vi.fn().mockReturnValue(revocation));
    const { unmount, logout } = renderInvitation({
      id: "first-account",
      name: "First Person",
      email: "first@secpal.dev",
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Sign in with another account" })
    );
    expect(server).toHaveBeenCalledTimes(1);
    unmount();
    await act(async () => {
      finish();
      await revocation;
    });
    expect(logout).not.toHaveBeenCalled();
  });

  it("allows the new account to accept after the previous account was rejected", async () => {
    vi.mocked(acceptInvitation).mockRejectedValueOnce(
      new AuthApiError("Unavailable.", undefined, 409)
    );
    const { changeAccount, discardProof } = renderInvitation({
      id: "wrong-account",
      name: "Wrong Person",
      email: "wrong@secpal.dev",
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Accept invitation" })
    );
    expect(await screen.findByRole("alert")).toBeVisible();

    changeAccount({
      id: "intended-account",
      name: "Intended Person",
      email: "intended@secpal.dev",
    });
    expect(
      screen.getByRole("button", { name: "Accept invitation" })
    ).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(discardProof).not.toHaveBeenCalled();
  });
});
