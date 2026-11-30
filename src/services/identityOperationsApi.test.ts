// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { authLifecycle } from "@/lib/authLifecycle";
import { apiFetch, fetchCsrfToken } from "./csrf";
import {
  acceptInvitation,
  prepareEmailChangePasskey,
  requestPasswordReset,
  resetPassword,
} from "./identityOperationsApi";

vi.mock("./csrf", () => ({
  apiFetch: vi.fn(),
  fetchCsrfToken: vi.fn(),
}));

const operationId = "019d30f1-767e-7210-bc31-2b8c1985bb61";
const token = "synthetic-operation-verifier";

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("identity operation transport", () => {
  it("does not send a verifier when the identifier is malformed", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(
      resetPassword(
        "bad/identifier",
        { token, password: "synthetic" },
        new AbortController().signal
      )
    ).rejects.toThrow("This operation is unavailable.");
    expect(fetch).not.toHaveBeenCalled();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("cancels an authenticated operation when the credential changes during CSRF setup", async () => {
    const ownsCredential = vi.fn().mockReturnValueOnce(false);
    vi.spyOn(authLifecycle, "observeAuthenticatedGeneration").mockReturnValue(
      ownsCredential
    );
    vi.mocked(fetchCsrfToken).mockResolvedValue();
    const signal = new AbortController().signal;

    await expect(
      acceptInvitation(operationId, { token }, signal)
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchCsrfToken).toHaveBeenCalledWith(signal);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it.each([
    { message: "No account for this address." },
    { message: "Request accepted.", account_exists: true },
  ])(
    "does not accept a password reset response that exposes account-dependent data",
    async (body) => {
      vi.mocked(apiFetch).mockResolvedValue(
        Response.json(body, { status: 202 })
      );
      await expect(
        requestPasswordReset(
          { email: "synthetic@secpal.dev" },
          new AbortController().signal
        )
      ).rejects.toThrow("This operation is unavailable.");
    }
  );

  it("consumes only a valid credential-bound email-change challenge that requires user verification", async () => {
    vi.spyOn(authLifecycle, "observeAuthenticatedGeneration").mockReturnValue(
      () => true
    );
    const challenge = {
      challenge_id: operationId,
      public_key: {
        challenge: "synthetic-public-challenge",
        rp_id: "app.secpal.dev",
        timeout: 60000,
        user_verification: "required",
      },
      expires_at: "2027-01-01T00:00:00Z",
    };
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(
        Response.json(
          {
            ...challenge,
            public_key: {
              ...challenge.public_key,
              user_verification: "preferred",
            },
          },
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(Response.json(challenge, { status: 201 }));
    const signal = new AbortController().signal;
    await expect(prepareEmailChangePasskey(signal)).rejects.toThrow(
      "This operation is unavailable."
    );
    await expect(prepareEmailChangePasskey(signal)).resolves.toEqual(challenge);
    expect(apiFetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/v1/me/email-change-requests/passkey-challenge"),
      expect.objectContaining({
        method: "POST",
        body: undefined,
        cache: "no-store",
        signal,
      })
    );
  });
});
