// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState, type FormEvent } from "react";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { Link } from "react-router";
import { useIdentitySubmission } from "@/hooks/useIdentitySubmission";
import { authLifecycle } from "@/lib/authLifecycle";
import { getAuthTransport } from "@/services/authTransport";
import {
  prepareEmailChangePasskey,
  requestEmailChange,
} from "@/services/identityOperationsApi";
import {
  getPasskeyAssertion,
  isPasskeySupported,
} from "@/services/passkeyBrowser";
import type { components } from "@/types/api/openapi.generated";
import { Button, Field, FieldLabel, Input } from "@/ui";
import { OperationFeedback } from "./OperationFeedback";

type SecondFactor =
  components["schemas"]["EmailChangeRequest"]["second_factor"];

export default function EmailChangePage() {
  const { _ } = useLingui();
  const { submit, pending, result } = useIdentitySubmission();
  const [method, setMethod] = useState<SecondFactor["method"]>("totp");
  const browser = getAuthTransport().kind === "browser-session";
  const canUsePasskey = browser && isPasskeySupported();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const current_password = String(form.get("current_password") ?? "");
    const code = String(form.get("code") ?? "").trim();
    if (!browser) return;
    const ownsCredential = authLifecycle.observeAuthenticatedGeneration();
    void submit(async (signal) => {
      let second_factor: SecondFactor = { method: "totp", code };
      if (method === "passkey") {
        const challenge = await prepareEmailChangePasskey(signal);
        if (!ownsCredential() || signal.aborted)
          throw new DOMException("Browser credential changed.", "AbortError");
        const credential = await getPasskeyAssertion(
          challenge.public_key,
          "required"
        );
        second_factor = {
          method: "passkey",
          challenge_id: challenge.challenge_id,
          credential,
        };
      }
      if (!ownsCredential() || signal.aborted)
        throw new DOMException("Browser credential changed.", "AbortError");
      await requestEmailChange(
        { email, current_password, second_factor },
        signal
      );
    });
  }

  return (
    <div className="max-w-xl space-y-5">
      <h1 className="text-2xl font-semibold">
        <Trans>Change your email address</Trans>
      </h1>
      {!browser ? (
        <p>
          <Trans>Open SecPal in your browser to request an email change.</Trans>
        </p>
      ) : result === "accepted" ? (
        <p role="status">
          <Trans>
            If the address is eligible, you will receive a confirmation link.
            Your current address stays active until confirmation.
          </Trans>
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={pending} className="space-y-4">
            <Field>
              <FieldLabel htmlFor="new-email">
                <Trans>New email address</Trans>
              </FieldLabel>
              <Input
                name="email"
                id="new-email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="email-current-password">
                <Trans>Current password</Trans>
              </FieldLabel>
              <Input
                name="current_password"
                id="email-current-password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            {canUsePasskey && (
              <Field>
                <FieldLabel htmlFor="email-proof-method">
                  <Trans>Verification method</Trans>
                </FieldLabel>
                <select
                  id="email-proof-method"
                  className="min-h-9 rounded-md border border-input bg-background px-3"
                  value={method}
                  onChange={(event) =>
                    setMethod(
                      event.target.value === "passkey" ? "passkey" : "totp"
                    )
                  }
                >
                  <option value="totp">{_(msg`Authenticator app`)}</option>
                  <option value="passkey">{_(msg`Passkey`)}</option>
                </select>
              </Field>
            )}
            {method === "totp" && (
              <Field>
                <FieldLabel htmlFor="email-proof-code">
                  <Trans>Authenticator code</Trans>
                </FieldLabel>
                <Input
                  id="email-proof-code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                />
              </Field>
            )}
            <OperationFeedback result={result} />
            <Button type="submit">
              <Trans>Request email change</Trans>
            </Button>
          </fieldset>
        </form>
      )}
      <Link to="/profile" className="text-primary underline">
        <Trans>Back to profile</Trans>
      </Link>
    </div>
  );
}
