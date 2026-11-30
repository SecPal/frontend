// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState, type FormEvent, type ReactNode } from "react";
import { Trans } from "@lingui/react/macro";
import { Link, useNavigate } from "react-router";
import { useAuth } from "@/hooks/useAuth";
import type { IdentityLink, IdentityLinkKind } from "@/lib/identityLink";
import { useIdentitySubmission } from "@/hooks/useIdentitySubmission";
import {
  LoginHeaderControls,
  LoginLegalFooter,
} from "@/components/LoginLegalMenu";
import { PublicRouteLoader } from "@/components/PublicRouteLoader";
import { getAuthTransport } from "@/services/authTransport";
import {
  acceptInvitation,
  confirmEmail,
  registerInvitedIdentity,
  requestPasswordReset,
  resetPassword,
} from "@/services/identityOperationsApi";
import type { components } from "@/types/api/openapi.generated";
import {
  Button,
  Card,
  CardContent,
  Field,
  FieldLabel,
  Input,
  LoginCardHeader,
  LoginCardTitle,
  LoginShell,
} from "@/ui";

import { OperationFeedback } from "./OperationFeedback";

type EmployeeLinkProof = components["schemas"]["EmployeeLinkProof"];

function emailSubmitted(form: HTMLFormElement): string {
  return String(new FormData(form).get("email") ?? "").trim();
}

function IdentityFrame({
  title,
  children,
}: {
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg items-center px-4 py-8">
      <Card className="w-full">
        <CardContent className="space-y-5 pt-6">
          <h1 className="text-2xl font-semibold">{title}</h1>
          {children}
        </CardContent>
      </Card>
    </main>
  );
}

function LoginLink() {
  return (
    <Link replace to="/login" className="text-primary underline">
      <Trans>Back to sign-in</Trans>
    </Link>
  );
}

export function IdentityLinkBrowserRequiredPage() {
  return (
    <LoginShell>
      <LoginHeaderControls />
      <LoginCardHeader className="w-full max-w-sm flex-1 justify-center py-16">
        <LoginCardTitle>
          <Trans>Open this account link in your browser.</Trans>
        </LoginCardTitle>
        <LoginLink />
      </LoginCardHeader>
      <LoginLegalFooter />
    </LoginShell>
  );
}

export function ForgotPasswordPage() {
  const { submit, pending, result } = useIdentitySubmission();
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = emailSubmitted(event.currentTarget);
    void submit((signal) => requestPasswordReset({ email }, signal));
  }

  return (
    <IdentityFrame title={<Trans>Reset your password</Trans>}>
      {result === "accepted" ? (
        <p role="status">
          <Trans>
            If the address is eligible, you will receive a password reset link.
          </Trans>
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field>
            <FieldLabel htmlFor="reset-email">
              <Trans>Email address</Trans>
            </FieldLabel>
            <Input
              id="reset-email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
            />
          </Field>
          <OperationFeedback result={result} />
          <Button type="submit" disabled={pending}>
            <Trans>Request reset link</Trans>
          </Button>
        </form>
      )}
      <LoginLink />
    </IdentityFrame>
  );
}

function NewPasswordField() {
  return (
    <Field>
      <FieldLabel htmlFor="new-password">
        <Trans>New password</Trans>
      </FieldLabel>
      <Input
        id="new-password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={12}
        maxLength={512}
        aria-describedby="new-password-help"
      />
      <p id="new-password-help" className="text-muted-foreground text-sm">
        <Trans>
          Use at least 12 characters with uppercase and lowercase letters, a
          number, and a symbol.
        </Trans>
      </p>
    </Field>
  );
}

function employeeProof(form: FormData): EmployeeLinkProof | undefined {
  if (!form.has("first_name")) return undefined;
  return {
    first_name: String(form.get("first_name") ?? "").trim(),
    last_name: String(form.get("last_name") ?? "").trim(),
    date_of_birth: String(form.get("date_of_birth") ?? ""),
  };
}

function EmployeeProofFields() {
  const [enabled, setEnabled] = useState(false);
  return (
    <fieldset className="space-y-3">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="mt-1"
        />
        <Trans>My invitation asks me to verify an Employee record</Trans>
      </label>
      {enabled && (
        <>
          <Field>
            <FieldLabel htmlFor="proof-first-name">
              <Trans>First name</Trans>
            </FieldLabel>
            <Input
              id="proof-first-name"
              name="first_name"
              maxLength={255}
              autoComplete="off"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="proof-last-name">
              <Trans>Last name</Trans>
            </FieldLabel>
            <Input
              id="proof-last-name"
              name="last_name"
              maxLength={255}
              autoComplete="off"
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="proof-birth-date">
              <Trans>Date of birth</Trans>
            </FieldLabel>
            <Input
              id="proof-birth-date"
              name="date_of_birth"
              type="date"
              autoComplete="off"
              required
            />
          </Field>
        </>
      )}
    </fieldset>
  );
}

interface InvitationFormProps {
  proof: IdentityLink;
  renderSignIn: (invitationAction: ReactNode) => ReactNode;
  onRegistered: () => void;
}

function InvitationForm(props: InvitationFormProps) {
  const auth = useAuth();
  return (
    <InvitationAttempt
      key={JSON.stringify([auth.user?.id, auth.membershipGeneration])}
      auth={auth}
      {...props}
    />
  );
}

function InvitationAttempt({
  proof,
  renderSignIn,
  onRegistered,
  auth,
}: InvitationFormProps & { auth: ReturnType<typeof useAuth> }) {
  const navigate = useNavigate();
  const [register, setRegister] = useState(false);
  const { pending, result, submit, clearFeedback } = useIdentitySubmission();
  const accountSwitch = useIdentitySubmission();
  const busy = pending || accountSwitch.pending;

  function selectExistingAccount() {
    if (register) {
      clearFeedback();
      setRegister(false);
      return;
    }
    void accountSwitch.submit(
      async (signal) => {
        const transport = getAuthTransport();
        if (transport.kind !== "browser-session") {
          throw new Error("Browser session required.");
        }
        await transport.logout({ signal, afterRevocation: auth.logout });
      },
      () => {
        accountSwitch.clearFeedback();
        clearFeedback();
      }
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const employee_proof = employeeProof(form);
    const base = {
      token: proof.token,
      ...(employee_proof && { employee_proof }),
    };
    if (register) {
      const name = String(form.get("name") ?? "").trim();
      const password = String(form.get("password") ?? "");
      void submit(
        (signal) =>
          registerInvitedIdentity(
            proof.operationId,
            { ...base, name, password },
            signal
          ),
        onRegistered
      );
      return;
    }
    void submit(
      (signal) => acceptInvitation(proof.operationId, base, signal),
      () => {
        auth.retryBootstrap();
        void navigate("/", { replace: true });
      }
    );
  }

  const canUseAccount =
    auth.isAuthenticated &&
    !auth.isLoading &&
    !auth.isVaultLocked &&
    !auth.bootstrapRecoveryReason;
  if (!register && !canUseAccount) {
    if (accountSwitch.pending) return <PublicRouteLoader />;
    return renderSignIn(
      <Button
        className="mx-6 mb-6"
        variant="outline"
        onClick={() => {
          clearFeedback();
          setRegister(true);
        }}
      >
        <Trans>Create an account with this invitation</Trans>
      </Button>
    );
  }

  return (
    <IdentityFrame
      title={
        register ? (
          <Trans>Create your account</Trans>
        ) : (
          <Trans>Accept invitation</Trans>
        )
      }
    >
      <form
        key={register ? "registration" : auth.user?.id}
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        {register && (
          <>
            <Field>
              <FieldLabel htmlFor="registration-name">
                <Trans>Display name</Trans>
              </FieldLabel>
              <Input
                id="registration-name"
                name="name"
                autoComplete="name"
                maxLength={255}
                required
              />
            </Field>
            <NewPasswordField />
          </>
        )}
        <EmployeeProofFields />
        <OperationFeedback result={accountSwitch.result ?? result} />
        <Button type="submit" disabled={busy || result === "unavailable"}>
          {register ? (
            <Trans>Create account</Trans>
          ) : (
            <Trans>Accept invitation</Trans>
          )}
        </Button>
      </form>
      <Button variant="outline" disabled={busy} onClick={selectExistingAccount}>
        {register ? (
          <Trans>Use an existing account</Trans>
        ) : (
          <Trans>Sign in with another account</Trans>
        )}
      </Button>
    </IdentityFrame>
  );
}

export function IdentityOperationPage({
  kind,
  proof,
  renderSignIn,
  discardProof,
}: {
  kind: IdentityLinkKind;
  proof: IdentityLink | null;
  renderSignIn: (invitationAction: ReactNode) => ReactNode;
  discardProof: () => void;
}) {
  const { retryBootstrap } = useAuth();
  const { pending, result, submit } = useIdentitySubmission();
  const [registered, setRegistered] = useState(false);
  const title = {
    reset: <Trans>Choose a new password</Trans>,
    verify: <Trans>Verify your email address</Trans>,
    "email-change": <Trans>Confirm your new email address</Trans>,
    invitation: <Trans>Accept invitation</Trans>,
  }[kind];

  if (result === "accepted" || registered) {
    return (
      <IdentityFrame title={title}>
        <p role="status">
          <Trans>The request has been completed.</Trans>
        </p>
        <LoginLink />
      </IdentityFrame>
    );
  }

  if (!proof) {
    return (
      <IdentityFrame title={title}>
        <p role="alert">
          <Trans>This operation is unavailable.</Trans>
        </p>
        <LoginLink />
      </IdentityFrame>
    );
  }

  if (kind === "invitation") {
    return (
      <InvitationForm
        proof={proof}
        renderSignIn={renderSignIn}
        onRegistered={() => {
          discardProof();
          setRegistered(true);
        }}
      />
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (proof === null || kind === "invitation") return;
    const { operationId, token } = proof;
    const password = String(
      new FormData(event.currentTarget).get("password") ?? ""
    );
    void submit(
      (signal) =>
        kind === "reset"
          ? resetPassword(operationId, { token, password }, signal)
          : confirmEmail(
              kind === "verify" ? "verification" : "change",
              operationId,
              { token },
              signal
            ),
      () => {
        discardProof();
        retryBootstrap();
      }
    );
  }

  return (
    <IdentityFrame title={title}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {kind === "reset" && <NewPasswordField />}
        <OperationFeedback result={result} />
        <Button type="submit" disabled={pending || result === "unavailable"}>
          {kind === "reset" ? (
            <Trans>Save new password</Trans>
          ) : (
            <Trans>Confirm email address</Trans>
          )}
        </Button>
      </form>
      <LoginLink />
    </IdentityFrame>
  );
}
