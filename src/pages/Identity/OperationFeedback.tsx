// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Trans } from "@lingui/react/macro";
import type { useIdentitySubmission } from "@/hooks/useIdentitySubmission";

export function OperationFeedback({
  result,
}: {
  result: ReturnType<typeof useIdentitySubmission>["result"];
}) {
  if (result === "unavailable") {
    return (
      <p role="alert">
        <Trans>This operation is unavailable.</Trans>
      </p>
    );
  }
  if (result === "invalid") {
    return (
      <p role="alert">
        <Trans>Check the information you entered and try again.</Trans>
      </p>
    );
  }
  if (result === "retry") {
    return (
      <p role="alert">
        <Trans>The request could not be completed. Please try again.</Trans>
      </p>
    );
  }
  return null;
}
